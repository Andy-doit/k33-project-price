import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { toVietnameseValidation } from '../http/validation-messages';

/**
 * Lỗi 4xx: giữ nguyên thông báo tiếng Việt cho người dùng.
 * Lỗi 5xx: chỉ trả câu chung, chi tiết (kèm đường dẫn file, SQL) ghi vào log, không gửi ra ngoài.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    if (exception instanceof HttpException && exception.getStatus() === HttpStatus.PAYLOAD_TOO_LARGE) {
      res.status(413).json({ statusCode: 413, message: 'File quá lớn: tối đa 25 MB mỗi file.' });
      return;
    }

    if (exception instanceof HttpException && exception.getStatus() < 500) {
      const body = exception.getResponse();
      // Lỗi kiểm dữ liệu (ValidationPipe): mảng câu tiếng Anh mặc định → tiếng Việt
      if (exception.getStatus() === HttpStatus.BAD_REQUEST && typeof body === 'object' && body && Array.isArray((body as { message?: unknown }).message)) {
        const message = ((body as { message: unknown[] }).message).map((m) => (typeof m === 'string' ? toVietnameseValidation(m) : m));
        res.status(400).json({ ...body, message });
        return;
      }
      res.status(exception.getStatus()).json(body);
      return;
    }

    // DB đang bận ghi (SQLite khóa / xung đột ghi / hết giờ chờ giao dịch): báo thử lại, không phải lỗi hệ thống
    if (isDbBusy(exception)) {
      this.logger.warn(`${req.method} ${req.url.split('?')[0]} → 503: DB đang bận (${(exception as Error).message.split('\n')[0].slice(0, 200)})`);
      if (res.headersSent) return;
      res.setHeader('Retry-After', '5');
      res.status(503).json({ statusCode: 503, message: 'Hệ thống đang bận lưu dữ liệu khác. Vui lòng thử lại sau vài giây.' });
      return;
    }

    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const detail = exception instanceof Error ? exception.stack ?? exception.message : String(exception);
    this.logger.error(`${req.method} ${req.url.split('?')[0]} → ${status}: ${detail}`);
    if (res.headersSent) return;
    res.status(status).json({
      statusCode: status,
      message: 'Hệ thống gặp lỗi khi xử lý yêu cầu. Vui lòng thử lại; nếu vẫn lỗi, báo quản trị viên.',
    });
  }
}

/**
 * Lỗi do DB đang bận chứ không phải dữ liệu sai: Prisma P2034 (xung đột ghi), P2028 (hết giờ giao dịch),
 * P1008 (lệnh ghi qua model chờ khoá quá busy_timeout — đo thật: nạp file lớn giữ khoá ghi tới ~21 s), SQLite BUSY/locked.
 */
export function isDbBusy(exception: unknown): boolean {
  if (!(exception instanceof Error)) return false;
  const code = (exception as { code?: unknown }).code;
  if (code === 'P2034' || code === 'P2028' || code === 'P1008') return true;
  return /SQLITE_BUSY|database is locked|Socket timeout|Timed out fetching a new connection|failed to respond to a query within the configured timeout/i.test(exception.message);
}
