/**
 * Đọc biến môi trường dạng số dương (giới hạn, thời gian chờ, bộ nhớ).
 * Không đặt hoặc để trống: dùng mặc định. Đặt sai ("abc", "0", "-5"): dừng khởi động và báo rõ,
 * vì số âm lặng lẽ lọt vào sẽ chặn mọi thao tác ghi hoặc làm mọi lần đọc file quá giờ.
 */
export function positiveNumberEnv(name: string, fallback: number, env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Biến môi trường ${name} phải là số dương (đang đặt "${raw}"). Sửa hoặc xóa dòng này trong .env rồi chạy lại.`);
  }
  return value;
}
