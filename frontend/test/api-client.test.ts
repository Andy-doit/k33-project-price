import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, fetchApi, isEditConflict } from '@/lib/api-client';

afterEach(() => vi.unstubAllGlobals());

describe('fetchApi báo lỗi kèm mã', () => {
  it('409 người khác vừa sửa: giữ lời nhắn và nhận ra là xung đột', async () => {
    const body = { statusCode: 409, code: 'EDIT_CONFLICT', message: 'Giá cước vừa được An sửa. Tải lại để xem trước khi sửa tiếp.' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 409 })));
    const err = await fetchApi('/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as Error).message).toContain('An sửa');
    expect(isEditConflict(err)).toBe(true);
  });

  it('lỗi khác không bị coi là xung đột', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"sai"}', { status: 400 })));
    const err = await fetchApi('/x').catch((e: unknown) => e);
    expect(isEditConflict(err)).toBe(false);
    expect(isEditConflict(new Error('x'))).toBe(false);
  });
});

describe('fetchApi khi máy chủ không trả lời bình thường', () => {
  it('trang lỗi HTML của nginx (502) không in ra màn hình, thay bằng lời nhắn dễ hiểu', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html><body><h1>502 Bad Gateway</h1>nginx</body></html>', { status: 502 })));
    const err = (await fetchApi('/x').catch((e: unknown) => e)) as ApiError;
    expect(err.status).toBe(502);
    expect(err.message).not.toMatch(/html|nginx/i);
    expect(err.message).toMatch(/máy chủ/);
  });

  it('mất mạng: báo lỗi có mã 0, không phải lỗi lạ của trình duyệt', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const err = (await fetchApi('/x').catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.message).toMatch(/mạng/);
  });

  it('người dùng hủy yêu cầu thì giữ nguyên lỗi hủy', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('aborted', 'AbortError'); }));
    const err = await fetchApi('/x').catch((e: unknown) => e);
    expect((err as Error).name).toBe('AbortError');
  });
});
