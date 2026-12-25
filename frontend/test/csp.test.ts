import { describe, expect, it } from 'vitest';
import nextConfig, { contentSecurityPolicy } from '../next.config.mjs';

describe('D2 CSP', () => {
  it('bản production: script, kết nối, ảnh chỉ từ chính trang; không eval, không websocket', () => {
    const csp: string = contentSecurityPolicy(false);
    const dir = (name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `));
    expect(dir('default-src')).toBe("default-src 'self'");
    expect(dir('script-src')).toBe("script-src 'self' 'unsafe-inline'");
    expect(dir('connect-src')).toBe("connect-src 'self'");
    expect(dir('img-src')).toBe("img-src 'self' data: blob:");
    expect(dir('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(dir('object-src')).toBe("object-src 'none'");
    expect(csp).not.toMatch(/https?:|\*/);
  });

  it('next dev vẫn chạy được (eval + websocket nạp lại code)', () => {
    const csp: string = contentSecurityPolicy(true);
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toMatch(/connect-src 'self' ws: wss:/);
  });

  it('header gắn cho mọi đường dẫn', async () => {
    const rules = await nextConfig.headers();
    const all = rules.find((r) => r.source === '/:path*');
    expect(all?.headers.find((h) => h.key === 'Content-Security-Policy')?.value).toContain("default-src 'self'");
  });
});
