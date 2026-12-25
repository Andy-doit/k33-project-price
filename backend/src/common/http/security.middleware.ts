import type { NextFunction, Request, Response } from 'express';

/** Header bảo vệ cơ bản; API chỉ trả JSON/file nên chặn mọi nội dung chủ động. */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  // Không lộ framework máy chủ (Express tự thêm X-Powered-By) (F175)
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Giới hạn số yêu cầu theo địa chỉ gọi, cửa sổ cố định, chỉ với yêu cầu `applies` chọn.
 * Bộ nhớ trong một tiến trình: đủ cho một máy chủ; nhiều máy chủ cần Redis.
 */
export function fixedWindowLimit(limit: number, windowMs: number, applies: (req: Request) => boolean, now: () => number = Date.now) {
  const buckets = new Map<string, Bucket>();
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!applies(req)) return next();
    const t = now();
    if (buckets.size > 5000) for (const [k, b] of buckets) if (b.resetAt <= t) buckets.delete(k);
    const key = req.ip ?? 'unknown';
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= t) {
      buckets.set(key, { count: 1, resetAt: t + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > limit) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - t) / 1000)));
      res.status(429).json({ statusCode: 429, message: 'Thao tác quá nhanh, vui lòng thử lại sau ít phút.' });
      return;
    }
    next();
  };
}

/** Giới hạn số yêu cầu ghi (POST/PUT/PATCH/DELETE). */
export function writeRateLimit(limit: number, windowMs: number, now: () => number = Date.now) {
  return fixedWindowLimit(limit, windowMs, (req) => !['GET', 'HEAD', 'OPTIONS'].includes(req.method), now);
}

/** Giới hạn đường công khai (link báo giá cho khách) để không dò token hàng loạt được. */
export function publicRateLimit(limit: number, windowMs: number, now: () => number = Date.now) {
  return fixedWindowLimit(limit, windowMs, (req) => (req.originalUrl || req.url).startsWith('/api/v1/public/'), now);
}

/**
 * Chặn yêu cầu ghi do trang web khác gửi kèm cookie đăng nhập (CSRF), thêm một lớp ngoài SameSite=Lax.
 * Trình duyệt hiện đại gửi Sec-Fetch-Site: same-origin cho chính ứng dụng (kể cả qua proxy của Next).
 * Không có cả Sec-Fetch-Site lẫn Origin thì không phải trình duyệt (curl, script nội bộ): cho qua,
 * vì những nơi đó không mang cookie của người dùng.
 */
export function sameOriginWrites(allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins.map((o) => o.trim().replace(/\/$/, '')).filter(Boolean));
  return (req: Request, res: Response, next: NextFunction): void => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const site = String(req.headers['sec-fetch-site'] ?? '');
    const origin = String(req.headers.origin ?? '').replace(/\/$/, '');
    if (site === 'same-origin' || site === 'none') return next();
    if (origin && allowed.has(origin)) return next();
    if (!site && !origin) return next();
    if (!site && origin) {
      // Trình duyệt cũ không gửi Sec-Fetch-Site: so tên miền của Origin với tên miền người dùng đang mở
      const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim();
      try {
        if (host && new URL(origin).host === host) return next();
      } catch {
        /* Origin hỏng: chặn bên dưới */
      }
    }
    res.status(403).json({ statusCode: 403, message: 'Yêu cầu không đến từ trang của ứng dụng nên bị chặn.' });
  };
}
