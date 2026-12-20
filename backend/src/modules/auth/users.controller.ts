import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuditService } from '@modules/audit/audit.service';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { ROLES, Roles, type AuthUser } from './roles';

class CreateUserDto {
  @IsString()
  @MaxLength(40)
  username!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  display_name?: string;

  @IsString()
  @MaxLength(200)
  password!: string;

  @IsIn(ROLES)
  role!: string;

  @IsOptional()
  @IsBoolean()
  can_see_cost?: boolean;

  /** Bắt buộc khi vai trò là Khách hàng */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customer_id?: string;
}

class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  display_name?: string;

  @IsOptional()
  @IsIn(ROLES)
  role?: string;

  @IsOptional()
  @IsBoolean()
  can_see_cost?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  customer_id?: string;
}

class PasswordDto {
  @IsString()
  @MaxLength(200)
  password!: string;
}

/** Quản trị quản lý tài khoản. Mỗi thay đổi ghi nhật ký kèm nội dung đổi (không có mật khẩu). */
@ApiTags('Người dùng')
@Roles('ADMIN')
@Controller('api/v1/users')
export class UsersController {
  constructor(private readonly auth: AuthService, private readonly audit: AuditService) {}

  @Get()
  list() {
    return this.auth.listUsers();
  }

  @Post()
  async create(@Body() dto: CreateUserDto, @CurrentUser() admin: AuthUser) {
    const user = await this.auth.createUser({
      username: dto.username,
      displayName: dto.display_name,
      password: dto.password,
      role: dto.role,
      canSeeCost: dto.can_see_cost,
      customerId: dto.customer_id,
    });
    await this.audit.record({ userId: admin.id, username: admin.username, action: 'Tạo tài khoản', target: user.username, detail: { role: user.role, can_see_cost: user.canSeeCost, customer_id: user.customerId }, status: 201 });
    return user;
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() admin: AuthUser) {
    const user = await this.auth.updateUser(id, { displayName: dto.display_name, role: dto.role, canSeeCost: dto.can_see_cost, active: dto.active, customerId: dto.customer_id });
    await this.audit.record({ userId: admin.id, username: admin.username, action: 'Sửa tài khoản', target: user.username, detail: { ...dto }, status: 200 });
    return user;
  }

  @Post(':id/password')
  @HttpCode(200)
  async resetPassword(@Param('id') id: string, @Body() dto: PasswordDto, @CurrentUser() admin: AuthUser) {
    await this.auth.resetPassword(id, dto.password);
    await this.audit.record({ userId: admin.id, username: admin.username, action: 'Đặt lại mật khẩu', target: id, status: 200 });
    return { ok: true };
  }
}
