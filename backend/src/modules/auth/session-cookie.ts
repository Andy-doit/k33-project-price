import type { Request, Response } from 'express';

export const SESSION_COOKIE = 'k33_session';
export const SESSION_DAYS = 7;

/** Đọc cookie phiên từ header; không cần thêm thư viện cookie-parser. */
export function readSessionToken(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE) {
      const value = decodeURIComponent(part.slice(eq + 1).trim());
      return /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : null;
    }
  }
  return null;
}

/** Cookie Secure khi chạy production hoặc khi đặt COOKIE_SECURE=on (hosting có HTTPS). */
function secureFlag(): boolean {
  const flag = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (flag === 'on') return true;
  if (flag === 'off') return false;
  return process.env.NODE_ENV === 'production';
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureFlag(),
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: secureFlag(), path: '/' });
}
