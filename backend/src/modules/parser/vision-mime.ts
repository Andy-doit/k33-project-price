const BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' };

/**
 * Loại file gửi cho AI đọc ảnh/PDF. Trình duyệt hoặc công cụ gửi file có thể khai sai hoặc để trống
 * (application/octet-stream), và AI từ chối mọi loại không phải ảnh. Nên nhận theo mấy byte đầu file,
 * rồi mới tới đuôi file, cuối cùng là loại người gửi khai.
 */
export function visionMimeType(buffer: Buffer, ext: string | undefined, declared: string): string {
  const head = buffer.subarray(0, 12);
  if (head.length >= 8 && head.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 12 && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (head.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return BY_EXT[(ext || '').toLowerCase()] ?? declared;
}
