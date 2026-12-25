/** Kết quả lưu có hỏi lại: người dùng bỏ qua thì giữ câu báo để hiện cạnh ô vừa gõ */
export type UnusualSaveResult = { saved: true } | { saved: false; message: string };

/**
 * Lưu một lần; máy chủ báo số "bất thường" (giá lệch ×10, tỷ giá ngoài khoảng thường gặp) thì hỏi lại,
 * đồng ý mới gửi lại kèm xác nhận. Lỗi khác ném ra như cũ.
 */
export async function saveWithUnusualConfirm(
  save: (confirmed: boolean) => Promise<unknown>,
  ask: (message: string) => Promise<boolean>,
): Promise<UnusualSaveResult> {
  try {
    await save(false);
    return { saved: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (!message.includes('bất thường')) throw err;
    if (!(await ask(message))) return { saved: false, message };
    await save(true);
    return { saved: true };
  }
}
