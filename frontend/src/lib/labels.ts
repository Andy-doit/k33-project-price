import { vnTodayIso } from './datetime';
import { noteText } from './note-tags';
import { SURCHARGE_UNITS } from './money';

type BatchDates = { effective_from?: string | null; effective_to?: string | null };

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Trạng thái bảng giá. Bảng ACTIVE nhưng đã qua ngày hết hạn (hoặc chưa tới ngày hiệu lực) thì
 * hệ thống không dùng để báo giá, nên không được ghi "Đang áp dụng". So ngày theo giờ Việt Nam như máy chủ.
 */
export function formatBatchStatus(status: string, dates?: BatchDates, today = vnTodayIso()): string {
  if (status === 'ACTIVE' && dates?.effective_to && dates.effective_to.slice(0, 10) < today) {
    return `Hết hạn từ ${ddmm(dates.effective_to.slice(0, 10))}, không dùng báo giá`;
  }
  if (status === 'ACTIVE' && dates?.effective_from && dates.effective_from.slice(0, 10) > today) {
    return `Chờ hiệu lực từ ${ddmm(dates.effective_from.slice(0, 10))}`;
  }
  switch (status) {
    case 'ACTIVE':
      return 'Đang áp dụng';
    case 'APPROVED':
      return 'Đã duyệt (Chờ kích hoạt)';
    case 'SCHEDULED':
      return 'Chờ hiệu lực';
    case 'PENDING_REVIEW':
      return 'Chờ duyệt';
    case 'INGESTING':
      return 'Nạp dở, cần đọc lại';
    case 'AI_UNAVAILABLE':
      return 'Chờ AI đọc lại';
    case 'SUPERSEDED':
      return 'Đã thay thế';
    case 'REJECTED':
      return 'Đã hủy';
    default:
      return status;
  }
}

export function formatVatStatus(status?: string | null): string {
  switch (status) {
    case 'INCLUDED':
      return 'Đã gồm VAT';
    case 'EXCL':
      return 'Chưa gồm VAT';
    case 'UNKNOWN':
      return 'Chưa rõ VAT';
    default:
      return 'Chưa rõ VAT';
  }
}

export function formatIngestionMode(mode?: string): string {
  switch (mode) {
    // Cùng cách gọi với dòng "Đọc bởi" ở Trợ lý bảng giá
    case 'HYBRID_EXCEL_AI':
      return 'hệ thống + AI (giá do hệ thống đọc, AI rà ghi chú)';
    case 'AI_VISION':
      return 'AI (file ảnh/PDF)';
    case 'RULE_ONLY_NO_AI':
      return 'hệ thống (quy tắc, không dùng AI)';
    case 'AI_UNAVAILABLE':
      return 'hệ thống (AI lỗi hoặc chưa có Key)';
    default:
      return 'hệ thống';
  }
}

export function formatFuelStatus(status: string): string {
  switch (status) {
    case 'INCLUDED':
      return 'Đã gồm PPXD';
    case 'EXCL':
      return 'Chưa gồm PPXD';
    case 'UNKNOWN':
      return 'Chưa rõ PPXD';
    default:
      return status;
  }
}

/**
 * PPXD của một giá đã tính (So sánh giá): giá bán là all-in nên PPXD "chưa gồm" trong cước gốc đã được cộng vào.
 * Lựa chọn bị khóa (chưa có giá) thì nói tình trạng cước gốc như cũ.
 */
export function formatFuelInPrice(status: string, priced: boolean): string {
  if (priced && status === 'EXCL') return 'Đã cộng PPXD vào giá';
  return formatFuelStatus(status);
}

/** PPXD của một dòng giá kèm mức % đã cộng vào đơn giá trọn gói (Bảng giá đang dùng), cùng kiểu với "VAT +8%" */
export function formatFuelRate(status: string, percent: number | null | undefined): string {
  if (status !== 'EXCL') return formatFuelStatus(status);
  return percent === null || percent === undefined ? 'Thiếu % PPXD' : `PPXD +${percent.toLocaleString('vi-VN')}%`;
}

/** Trạng thái một khoản phụ phí / quy tắc đọc từ file */
export const RULE_STATUS_LABEL: Record<string, string> = {
  NEED_REVIEW: 'Cần kiểm',
  PENDING_REVIEW: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  HOLD: 'Giữ lại',
  ACTIVE: 'Đang áp dụng',
  SUPERSEDED: 'Đã thay thế',
};

/**
 * Ghi chú của khoản phụ phí cho người đọc: bỏ thẻ máy ([UNSUPPORTED_RULE], "· INFERRED_AI"),
 * "[Lần trước: 20000 PER_SHIPMENT · ACTIVE]" thành "[Lần trước: 20.000/lô · Đang áp dụng]".
 */
export function ruleNoteText(notes?: string | null): string {
  return (notes ?? '')
    .replace(/\[Lần trước: ([\d.]+) ([A-Z_]+) · ([A-Z_]+)\]/g, (_m, amount: string, unit: string, status: string) => {
      const n = Number(amount);
      const value = unit === 'PERCENT' ? `${n.toLocaleString('vi-VN')}%` : `${n.toLocaleString('vi-VN')}${SURCHARGE_UNITS[unit] ?? ''}`;
      return `[Lần trước: ${value} · ${RULE_STATUS_LABEL[status] ?? status}]`;
    })
    .replace(/\s*·\s*INFERRED_AI\]/g, ']')
    .replace(/ ?\[UNSUPPORTED_RULE\]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function formatRuleStatus(status: string): string {
  switch (status) {
    case 'VALID':
      return 'Đạt';
    case 'WARNING':
      return 'Cần kiểm tra';
    case 'ERROR':
      return 'Lỗi';
    default:
      return status;
  }
}

export function formatRegionName(region: string): string {
  switch (region) {
    case 'ALL':
      return 'Tất cả tuyến';
    case 'MULTI_ZONE':
      return 'Đa vùng (Zone)';
    case 'CANADA':
      return 'Canada';
    case 'USA':
      return 'Mỹ (USA)';
    case 'AU':
      return 'Úc (AU)';
    case 'UK':
      return 'Anh (UK)';
    case 'EU':
      return 'Châu Âu (EU)';
    case 'NZ':
      return 'New Zealand';
    default:
      return region;
  }
}

/**
 * Giá "cộng thêm theo nấc": cỡ nấc lấy theo file ("+1KG TIẾP THEO" là 1 kg, "+0.5KG" là 0,5 kg).
 * Dòng cũ không lưu cỡ nấc thì máy tính theo 0,5 kg, nên chữ cũng ghi 0,5 kg cho khớp.
 */
export function perStepLabel(step?: number | null): string {
  const size = step && step > 0 ? step : 0.5;
  return `mỗi ${size.toLocaleString('vi-VN')} kg thêm`;
}

const EDIT_FIELD_LABELS: Record<string, string> = {
  base_rate: 'Giá cước',
  fuel_status: 'Phụ phí xăng dầu (PPXD)',
  fuel_rate_percent: '% PPXD',
  vat_status: 'VAT',
  vat_rate_percent: '% VAT',
  footnote_text: 'Ghi chú',
  currency: 'Loại tiền',
  dim_divisor: 'Hệ số DIM',
  weight_step: 'Bước làm tròn cân',
  min_billable_weight: 'Cân tối thiểu',
};

/** Tên trường trong lịch sử sửa (máy ghi tên kỹ thuật) */
export function formatEditField(field: string): string {
  return EDIT_FIELD_LABELS[field] ?? field;
}

/**
 * Trả lời câu hỏi PPXD/VAT ghi trạng thái kèm % ("EXCL (8%)", "INCLUDED (null%)"): đọc trạng thái thành chữ,
 * % viết kiểu Việt ("Chưa gồm VAT 8%"). "Đã gồm" với 0% là số giữ chỗ nên không ghi %.
 * Sửa tay chỉ ghi mã ("EXCL") thì đọc như cũ.
 */
function statusWithPct(value: string, label: (status: string) => string): string {
  const m = value.match(/^(\w+)\s*\(([^)%]*)%?\)$/);
  if (!m) return label(value);
  const status = m[1] === 'null' ? 'UNKNOWN' : m[1];
  const raw = m[2].trim();
  const pct = raw === '' || raw === 'null' ? null : Number(raw);
  if (pct === null || !Number.isFinite(pct) || (status === 'INCLUDED' && pct === 0)) return label(status);
  return `${label(status)} ${pct.toLocaleString('vi-VN')}%`;
}

/** Giá trị cũ/mới trong lịch sử sửa: mã trạng thái thành chữ, ghi chú bỏ thẻ máy. Trống thì "(rỗng)". */
export function formatEditValue(field: string, value?: string | null): string {
  // Máy ghi "null" khi ô chưa có giá trị (vd. bước làm tròn cân chưa đặt)
  if (value === null || value === undefined || value === '' || value === 'null') return '(rỗng)';
  if (field === 'fuel_status') return statusWithPct(value, formatFuelStatus);
  if (field === 'vat_status') return statusWithPct(value, formatVatStatus);
  if (field === 'footnote_text') return noteText(value) || '(rỗng)';
  return value;
}

/** Lý do máy ghi sẵn trong lịch sử sửa (tiếng Anh, tên kỹ thuật) → chữ cho người đọc */
const EDIT_REASON_LABELS: Record<string, string> = {
  'Ops Inline Edit': 'Sửa tay một ô',
  'Ops Bulk Edit': 'Sửa nhiều dòng một lúc',
  'Ops VAT Verification': 'Xác nhận VAT',
  'Ops Bulk VAT Verification': 'Xác nhận VAT nhiều dòng',
};

export function formatEditReason(reason?: string | null): string {
  if (!reason) return 'Chỉnh sửa thủ công';
  return EDIT_REASON_LABELS[reason] ?? reason;
}

/** Trạng thái một kết quả tính giá, cho người đọc */
export function formatQuoteStatus(status?: string | null): string {
  switch (status) {
    case 'QUOTABLE':
      return 'Báo giá được';
    case 'QUOTABLE_WITH_ASSUMPTIONS':
      return 'Báo giá được, có giả định';
    case 'BLOCKED':
      return 'Tạm khóa';
    default:
      return status ?? '';
  }
}

/** Số này đến từ đâu: đọc từ file, AI suy ra, hay người vận hành đã xác nhận */
export function formatConfidence(confidence?: string | null): string {
  switch (confidence) {
    case 'FROM_FILE':
      return 'Theo file';
    case 'INFERRED_AI':
      return 'AI suy ra';
    case 'OPS_CONFIRMED':
      return 'Đã xác nhận';
    default:
      return confidence ?? '';
  }
}

/** Tên file dài (gọi API, tên liền không khoảng trắng) thì giữ đầu và đuôi, bỏ phần giữa, để menu không tràn khung */
export function shortFileName(name: string, max = 60): string {
  const chars = Array.from(name);
  if (chars.length <= max) return name;
  const tail = Math.min(16, Math.floor(max / 3));
  return `${chars.slice(0, max - tail - 1).join('')}…${chars.slice(-tail).join('')}`;
}
