import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import type { Response } from 'express';
import type { AuthedRequest } from '@modules/auth/auth.guard';
import { AuditService } from './audit.service';

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Đường đã tự ghi nhật ký riêng (đăng nhập/đăng xuất) hoặc chỉ là tính thử, không đổi dữ liệu */
/** Tên thao tác dễ đọc; đường chưa có tên thì ghi phương thức + đường */
const LABELS: Record<string, string> = {
  'POST /api/v1/auth/password': 'Đổi mật khẩu của mình',
  'PUT /api/v1/system/ai-config': 'Lưu cài đặt AI',
  'PUT /api/v1/system/ai-config/enabled': 'Bật/tắt AI',
  'POST /api/v1/system/ai-config/test': 'Thử kết nối AI',
  'DELETE /api/v1/system/ai-config': 'Xóa cài đặt AI',
  'POST /api/v1/intake/uploads': 'Nạp bảng giá',
  'POST /api/v1/intake/upload': 'Nạp bảng giá',
  'POST /api/v1/intake/batches/:batchId/reparse': 'Đọc lại bảng giá',
  'POST /api/v1/intake/batches/:batchId/clarifications/answer-many': 'Trả lời câu hỏi bảng giá',
  'POST /api/v1/intake/batches/:batchId/clarifications/:questionId/answer': 'Trả lời câu hỏi bảng giá',
  'POST /api/v1/intake/batches/:batchId/clarifications/generate-skill': 'Lưu ghi nhớ theo đại lý',
  'PATCH /api/v1/skills/:skillId': 'Sửa ghi nhớ theo đại lý',
  'DELETE /api/v1/skills/:skillId': 'Xóa ghi nhớ theo đại lý',
  'POST /api/v1/guidance': 'Thêm hướng dẫn đọc file',
  'PATCH /api/v1/guidance/:id': 'Sửa hướng dẫn đọc file',
  'DELETE /api/v1/guidance/:id': 'Xóa hướng dẫn đọc file',
  'PATCH /api/v1/intake/items/:id': 'Sửa dòng giá',
  'PATCH /api/v1/intake/batches/:batchId/items/bulk': 'Sửa nhiều dòng giá',
  'PUT /api/v1/intake/batches/:batchId/finding-reviews': 'Ghi kết quả rà soát',
  'PATCH /api/v1/intake/batches/:batchId/surcharges/bulk': 'Sửa nhiều phụ phí',
  'PATCH /api/v1/intake/surcharges/:ruleId': 'Sửa phụ phí',
  'POST /api/v1/intake/batches/:id/approve': 'Duyệt bảng giá',
  'POST /api/v1/intake/batches/:id/activate': 'Đưa bảng giá vào dùng',
  'POST /api/v1/intake/batches/:id/reject': 'Từ chối bảng giá',
  'POST /api/v1/intake/batches/:id/clone-revision': 'Tạo bản sửa bảng giá',
  'POST /api/v1/quotes/simulate': 'Lưu phiếu báo giá',
  'POST /api/v1/quotes/snapshots/:code/shares': 'Tạo link gửi khách',
  'POST /api/v1/quotes/shares/:id/revoke': 'Thu hồi link gửi khách',
  'POST /api/v1/portal/requests': 'Khách gửi yêu cầu báo giá',
  'POST /api/v1/quote-requests/:id/close': 'Đóng yêu cầu báo giá',
  'POST /api/v1/customers': 'Thêm khách hàng',
  'PATCH /api/v1/customers/:id': 'Sửa khách hàng',
  'PUT /api/v1/settings/quote-document': 'Sửa thông tin trên phiếu báo giá',
  'POST /api/v1/catalog/surcharges/fuel': 'Thêm PPXD',
  'POST /api/v1/catalog/surcharges/fuel/:id/approve': 'Duyệt PPXD',
  'POST /api/v1/catalog/surcharges/fuel/:id/activate': 'Đưa PPXD vào dùng',
  'POST /api/v1/catalog/surcharges/fuel/:id/hold': 'Giữ PPXD',
  'PUT /api/v1/catalog/fx-rates/:currency': 'Sửa tỷ giá',
};

const SKIP = [/^\/api\/v1\/auth\/(login|logout)$/, /^\/api\/v1\/users(\/|$)/, /^\/api\/v1\/pricing-policies(\/|$)/, /^\/api\/v1\/quotes\/(compare|smart-query)$/, /\/clarifications\/tax-preview$/];

/**
 * Ghi nhật ký mọi thao tác ghi của người đã đăng nhập: phương thức, đường, mã kết quả.
 * Không ghi nội dung gửi lên (có thể có mật khẩu, API Key, giá).
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    if (!WRITE.has(req.method) || !req.user || SKIP.some((re) => re.test(req.path))) return next.handle();
    const user = req.user;
    const route = `${req.method} ${req.route?.path ?? req.path}`;
    const label = LABELS[route];
    // Đối tượng: mã phiếu báo giá nếu có, không thì mã trong đường (mã bảng giá, mã dòng...)
    const params = Object.values(req.params ?? {}).filter(Boolean).join(', ');
    const write = (status: number, result?: unknown) => {
      const code = (result as { snapshot_code?: unknown } | null)?.snapshot_code;
      const target = typeof code === 'string' ? code : label ? params || undefined : req.path;
      void this.audit.record({ userId: user.id, username: user.username, action: label ?? route, target, status });
    };
    return next.handle().pipe(
      tap({
        next: (result) => write(context.switchToHttp().getResponse<Response>().statusCode, result),
        error: (err: { status?: number; getStatus?: () => number }) => write(err?.getStatus?.() ?? err?.status ?? 500),
      }),
    );
  }
}
