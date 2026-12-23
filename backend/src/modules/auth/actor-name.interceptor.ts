import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import type { AuthedRequest } from './auth.guard';

/** Các ô "ai làm" mà giao diện cũ tự gửi lên (người duyệt, người sửa, người tạo). */
export const ACTOR_FIELDS = ['reviewer_name', 'editor_name', 'actor_name', 'verified_by', 'created_by'] as const;

/** Tên ghi vào hồ sơ "ai làm": tên hiển thị, không có thì tên đăng nhập */
export const actorNameOf = (user: { displayName?: string | null; username: string }) => user.displayName?.trim() || user.username;

/**
 * Tên người thao tác lấy từ tài khoản đang đăng nhập, không tin chữ gửi lên:
 * gọi thẳng API cũng không ghi được tên người khác vào hồ sơ duyệt hay lịch sử sửa giá.
 * Chạy sau guard (đã biết là ai) và trước ValidationPipe (DTO nhận giá trị đã thay).
 */
@Injectable()
export class ActorNameInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http') {
      const req = context.switchToHttp().getRequest<AuthedRequest>();
      const body = req.body as Record<string, unknown> | undefined;
      if (req.user && body && typeof body === 'object' && !Array.isArray(body) && !Buffer.isBuffer(body)) {
        const name = actorNameOf(req.user);
        // Chỉ thay ô đã gửi lên: không thêm ô lạ vào body của đường khác
        for (const field of ACTOR_FIELDS) if (field in body) body[field] = name;
      }
    }
    return next.handle();
  }
}
