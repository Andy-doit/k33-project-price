import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { Roles, STAFF, type AuthUser } from '@modules/auth/roles';
import { CurrentUser } from '@modules/auth/current-user.decorator';
import { CustomerService } from './customer.service';

class CustomerFieldsDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(120) contact_name?: string | null;
  @IsOptional() @IsString() @MaxLength(40) phone?: string | null;
  /** Để trống ("") là xóa email */
  @IsOptional() @ValidateIf((o: { email?: string | null }) => Boolean(o.email)) @IsEmail({}, { message: 'Email chưa đúng dạng.' }) @MaxLength(120) email?: string | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
  @IsOptional() @IsString() @MaxLength(80) sales_user_id?: string | null;
}

class CreateCustomerDto extends CustomerFieldsDto {
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{2,20}$/, { message: 'Mã khách chỉ gồm chữ không dấu, số, gạch; 2–20 ký tự.' })
  code?: string;
}

class UpdateCustomerDto extends CustomerFieldsDto {
  @IsOptional() @IsBoolean() active?: boolean;
}

const input = (dto: CustomerFieldsDto & { code?: string; active?: boolean }) => ({
  code: dto.code,
  name: dto.name,
  contactName: dto.contact_name,
  phone: dto.phone,
  email: dto.email === '' ? null : dto.email,
  note: dto.note,
  salesUserId: dto.sales_user_id,
  active: dto.active,
});

@ApiTags('Khách hàng')
@Roles(...STAFF)
@Controller('api/v1/customers')
export class CustomerController {
  constructor(private readonly customers: CustomerService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('search') search?: string, @Query('include_inactive') inactive?: string) {
    return this.customers.list(user, { search, includeInactive: inactive === '1' || inactive === 'true' });
  }

  @Post()
  create(@Body() dto: CreateCustomerDto, @CurrentUser() user: AuthUser) {
    return this.customers.create(user, input(dto));
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateCustomerDto, @CurrentUser() user: AuthUser) {
    return this.customers.update(user, id, input(dto));
  }
}
