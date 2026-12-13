/**
 * Cột giá "Zone 2 · AIR-AU · gửi từ Hà Nội": số vùng ở phần đầu, mã dịch vụ là một phần riêng.
 * Mã phải trùng nguyên văn: "AIR-AU" không phải "AIR-AU-TOLL".
 */
export function zonedColumn(destZone: string): { zone: string; codes: string[] } | undefined {
  const parts = destZone.normalize('NFC').split('·').map((p) => p.trim());
  const zone = /^zone\s*(\d{1,2})$/i.exec(parts[0] ?? '');
  return zone ? { zone: `Zone ${zone[1]}`, codes: parts.slice(1) } : undefined;
}
