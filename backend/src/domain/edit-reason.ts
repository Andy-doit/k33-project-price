/**
 * Chữ đầu lý do của các dòng lịch sử sửa do trả lời câu hỏi sinh ra.
 * "Đọc lại file" dựa vào đây để tách chỗ sửa tay (giữ lại) khỏi chỗ do câu trả lời (trả lời lại riêng):
 * đổi chữ ở nơi ghi thì phải đổi ở đây.
 */
export const ANSWER_REASON = {
  checklist: 'AI Checklist:',
  currency: 'Ops xác nhận giá ghi bằng',
  dim: 'Ops xác nhận hệ số DIM',
  rule: 'Quy tắc:',
} as const;
