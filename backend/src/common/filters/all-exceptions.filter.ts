import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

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
      res.status(exception.getStatus()).json(exception.getResponse());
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
