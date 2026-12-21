import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';

const req = (path: string, password?: string) =>
  new NextRequest(`http://localhost${path}`, {
    headers: password === undefined ? {} : { authorization: `Basic ${btoa(`k33:${password}`)}` },
  });

afterEach(() => vi.unstubAllEnvs());

describe('mật khẩu chung của trang', () => {
  it('đúng mật khẩu thì vào được, cả trang lẫn /api', () => {
    vi.stubEnv('SITE_PASSWORD', 'dung-mat-khau');
    expect(proxy(req('/', 'dung-mat-khau')).status).toBe(200);
    expect(proxy(req('/api/v1/rates', 'dung-mat-khau')).status).toBe(200);
  });

  it('thiếu hoặc sai mật khẩu thì bị hỏi mật khẩu, kể cả gọi thẳng /api', () => {
    vi.stubEnv('SITE_PASSWORD', 'dung-mat-khau');
    const none = proxy(req('/api/v1/rates'));
    expect(none.status).toBe(401);
    expect(none.headers.get('WWW-Authenticate')).toContain('Basic');
    expect(proxy(req('/', 'sai')).status).toBe(401);
    expect(proxy(req('/', 'dung-mat-khau-')).status).toBe(401);
  });

  it('không đặt mật khẩu chung thì đi thẳng tới trang đăng nhập, kể cả bản production', () => {
    vi.stubEnv('SITE_PASSWORD', '');
    vi.stubEnv('NODE_ENV', 'production');
    expect(proxy(req('/')).status).toBe(200);
  });

  it('chạy ở máy không đặt mật khẩu thì dùng bình thường', () => {
    vi.stubEnv('SITE_PASSWORD', '');
    vi.stubEnv('NODE_ENV', 'development');
    expect(proxy(req('/')).status).toBe(200);
  });

  it('link báo giá gửi khách mở được không cần mật khẩu chung; chỉ đúng hai đường đó', () => {
    vi.stubEnv('SITE_PASSWORD', 'dung-mat-khau');
    expect(proxy(req('/q/AbC_123-xyz')).status).toBe(200);
    expect(proxy(req('/api/v1/public/quotes/AbC_123-xyz')).status).toBe(200);
    expect(proxy(req('/q/abc/../../api/v1/rates')).status).toBe(401);
    expect(proxy(req('/api/v1/public/quotes/abc/extra')).status).toBe(401);
    expect(proxy(req('/api/v1/publicx')).status).toBe(401);
    expect(proxy(req('/q')).status).toBe(401);
    expect(proxy(req('/icon.svg')).status).toBe(200);
    expect(proxy(req('/manifest.webmanifest')).status).toBe(401);
  });
});
