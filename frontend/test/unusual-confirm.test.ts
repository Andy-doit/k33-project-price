import { describe, expect, it, vi } from 'vitest';
import { saveWithUnusualConfirm } from '@/lib/unusual-confirm';

const unusual = new Error('Giá bất thường: giá mới 450.000 đ gấp 10 lần giá đang có 45.000 đ.');

describe('N19: lưu giá có hỏi lại khi máy chủ báo bất thường', () => {
  it('lưu được ngay thì không hỏi', async () => {
    const save = vi.fn().mockResolvedValue({});
    const ask = vi.fn();
    expect(await saveWithUnusualConfirm(save, ask)).toEqual({ saved: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(false);
    expect(ask).not.toHaveBeenCalled();
  });

  it('báo bất thường, người dùng đồng ý: gửi lại kèm xác nhận', async () => {
    const save = vi.fn().mockRejectedValueOnce(unusual).mockResolvedValueOnce({});
    const ask = vi.fn().mockResolvedValue(true);
    expect(await saveWithUnusualConfirm(save, ask)).toEqual({ saved: true });
    expect(ask).toHaveBeenCalledWith(unusual.message);
    expect(save.mock.calls).toEqual([[false], [true]]);
  });

  it('người dùng bỏ qua: không gửi lại, trả câu báo để hiện cạnh ô', async () => {
    const save = vi.fn().mockRejectedValue(unusual);
    const ask = vi.fn().mockResolvedValue(false);
    expect(await saveWithUnusualConfirm(save, ask)).toEqual({ saved: false, message: unusual.message });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('lỗi khác (vd. người khác vừa sửa) ném ra như cũ, không hỏi', async () => {
    const conflict = new Error('An sửa lúc 10:00. Tải lại.');
    const save = vi.fn().mockRejectedValue(conflict);
    const ask = vi.fn();
    await expect(saveWithUnusualConfirm(save, ask)).rejects.toBe(conflict);
    expect(ask).not.toHaveBeenCalled();
  });
});
