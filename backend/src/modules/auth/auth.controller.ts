import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { IsString, MaxLength } from 'class-validator';
import { AuditService } from '@modules/audit/audit.service';
import { CurrentUser } from './current-user.decorator';
import { Public, ROLE_LABELS, ROLES, Roles, seesCost, type AuthUser } from './roles';
import { clearSessionCookie, readSessionToken, setSessionCookie } from './session-cookie';

class ChangePasswordDto {
  @IsString()
  @MaxLength(200)
  current_password!: string;

  @IsString()
  @MaxLength(200)
  new_password!: string;
}

class LoginDto {
  @IsString()
  @MaxLength(100)
  username!: string;

  @IsString()
  @MaxLength(200)
  password!: string;
}

export function me(user: AuthUser) {
  return {
    id: user.id,
    username: user.username,
    display_name: user.displayName,
    role: user.role,
    role_label: ROLE_LABELS[user.role],
    sees_cost: seesCost(user),
    customer_id: user.customerId ?? null,
  };
}

@ApiTags('Đăng nhập')
@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly audit: AuditService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const { token, expiresAt, user } = await this.auth.login(body?.username, body?.password, req.ip ?? 'unknown');
      setSessionCookie(res, token, expiresAt);
      await this.audit.record({ userId: user.id, username: user.username, action: 'Đăng nhập', status: 200 });
      return me(user);
    } catch (error) {
      const status = (error as { getStatus?: () => number }).getStatus?.() ?? 500;
      // Ghi tên đã nhập (không ghi mật khẩu) để Quản trị thấy ai đang bị dò mật khẩu
      if (typeof body?.username === 'string' && body.username.trim()) {
        await this.audit.record({ username: body.username.trim().toLowerCase(), action: 'Đăng nhập thất bại', status });
      }
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readSessionToken(req));
    clearSessionCookie(res);
    return { ok: true };
  }

  /** Ai đang đăng nhập; chưa đăng nhập thì user = null (không báo lỗi, để màn hình biết mà hiện màn đăng nhập) */
  @Public()
  @Get('me')
  async whoAmI(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = readSessionToken(req);
    const found = token ? await this.auth.userForToken(token) : null;
    if (!found) {
      if (token) clearSessionCookie(res);
      return { user: null };
    }
    if (found.renewed && token) setSessionCookie(res, token, found.expiresAt);
    return { user: me(found.user) };
  }

  @Roles(...ROLES)
  @Post('password')
  @HttpCode(200)
  async changePassword(@Body() dto: ChangePasswordDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    await this.auth.changeOwnPassword(user.id, dto.current_password, dto.new_password, readSessionToken(req));
    return { ok: true };
  }
}

