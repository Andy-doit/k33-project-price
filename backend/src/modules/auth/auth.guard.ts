import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { PUBLIC_KEY, REQUIRES_COST_KEY, ROLES_KEY, seesCost, type AuthUser, type Role } from './roles';
import { readSessionToken, setSessionCookie } from './session-cookie';

export type AuthedRequest = Request & { user?: AuthUser };

/**
 * Chặn mặc định mọi đường API: phải đăng nhập, và vai trò phải nằm trong @Roles của đường đó.
 * Đường quên ghi @Roles thì chỉ Quản trị gọi được, để quên không thành lộ dữ liệu.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);

  constructor(private readonly reflector: Reflector, private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    const token = readSessionToken(req);
    const found = token ? await this.auth.userForToken(token) : null;
    if (!found) throw new UnauthorizedException('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.');
    if (found.renewed && token) setSessionCookie(res, token, found.expiresAt);
    req.user = found.user;

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (found.user.role === 'ADMIN') return true;
    if (!allowed) {
      this.logger.warn(`Đường ${req.method} ${req.path} chưa khai báo vai trò: chỉ Quản trị được gọi.`);
      throw new ForbiddenException('Tài khoản của bạn không có quyền làm việc này.');
    }
    if (!allowed.includes(found.user.role)) throw new ForbiddenException('Tài khoản của bạn không có quyền làm việc này.');
    if (this.reflector.getAllAndOverride<boolean>(REQUIRES_COST_KEY, targets) && !seesCost(found.user)) {
      throw new ForbiddenException('Màn này có giá vốn và tên nhà cung cấp. Nhờ Quản trị bật quyền xem giá vốn cho tài khoản của bạn.');
    }
    return true;
  }
}
