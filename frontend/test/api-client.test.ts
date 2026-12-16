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
