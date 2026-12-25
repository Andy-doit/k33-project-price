import { describe, expect, it } from 'vitest';
import { ME_RETRY_MS, meRefetchInterval } from '@/hooks/useAuth';

describe('màn chờ kết nối máy chủ', () => {
  it('chưa kết nối được (máy chủ đang khởi động lại khi cập nhật) thì tự hỏi lại, không bắt người dùng bấm', () => {
    expect(meRefetchInterval({ state: { status: 'error' } })).toBe(ME_RETRY_MS);
    expect(ME_RETRY_MS).toBeLessThanOrEqual(10_000);
  });

  it('đã kết nối hoặc đang tải lần đầu thì không hỏi lại liên tục', () => {
    expect(meRefetchInterval({ state: { status: 'success' } })).toBe(false);
    expect(meRefetchInterval({ state: { status: 'pending' } })).toBe(false);
  });
});
