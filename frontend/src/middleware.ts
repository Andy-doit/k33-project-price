import { NextResponse, type NextRequest } from 'next/server';

/**
 * Lớp khóa thêm (tùy chọn): một mật khẩu chung cho cả trang, dùng cho bản chạy thử chưa muốn ai thấy trang đăng nhập.
 * Dữ liệu được bảo vệ bằng đăng nhập từng người ở máy chủ (mặc định từ chối), nên không đặt SITE_PASSWORD thì đi thẳng.
 * Có đặt thì khách hàng cũng phải biết mật khẩu chung mới vào được cổng khách: bản chính thức nên để trống.
 */
const REALM = 'K33 Pricing';

function sameText(a: string, b: string): boolean {
  // So hết chiều dài để thời gian trả lời không lộ mật khẩu đúng được bao nhiêu ký tự
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function passwordFrom(header: string | null): string | null {
  if (!header?.startsWith('Basic ')) return null;
  try {
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(header.slice(6).trim()), (c) => c.charCodeAt(0)));
    const colon = decoded.indexOf(':');
    return colon === -1 ? null : decoded.slice(colon + 1);
  } catch {
    return null;
  }
}

/**
 * Link báo giá gửi khách: khách không có mật khẩu chung nên trang /q/..., API /api/v1/public/... và icon trang để ngỏ.
 * Máy chủ chỉ trả phần phiếu gửi khách theo token khó đoán, có hạn, có giới hạn số lần gọi.
 */
export function isPublicPath(pathname: string): boolean {
  // icon.svg: biểu tượng tab của trang link, không chứa dữ liệu
  if (pathname === '/icon.svg') return true;
  return /^\/q\/[A-Za-z0-9_-]+\/?$/.test(pathname) || /^\/api\/v1\/public\/quotes\/[A-Za-z0-9_-]+$/.test(pathname);
}

export function middleware(request: NextRequest) {
  if (isPublicPath(request.nextUrl.pathname)) return NextResponse.next();
  const expected = process.env.SITE_PASSWORD?.trim();
  if (!expected) return NextResponse.next();
  const given = passwordFrom(request.headers.get('authorization'));
  if (given !== null && sameText(given, expected)) return NextResponse.next();
  return new NextResponse('Cần mật khẩu để vào trang báo giá K33.', {
    status: 401,
    headers: { 'WWW-Authenticate': `Basic realm="${REALM}", charset="UTF-8"`, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export const config = {
  // Khóa cả trang lẫn /api (proxy sang máy chủ); chỉ chừa file tĩnh của Next
  matcher: ['/((?!_next/static|_next/image).*)'],
};
