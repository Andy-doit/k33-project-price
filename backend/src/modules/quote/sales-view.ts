import { BadRequestException, HttpException } from '@nestjs/common';
import { goodsKey } from '@domain/goods-key';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { PARTNER_CATALOG } from '@domain/partner-code';
import { transportModeOf } from '@domain/transport-mode';
import { publicCommodity, publicDeliveryScope, publicServiceName } from './customer-view';

/**
 * Dữ liệu báo giá cho người KHÔNG được xem giá vốn (Sales chưa được Quản trị bật quyền).
 * Chỉ giữ các trường liệt kê dưới đây (danh sách cho phép, không phải danh sách cấm): thêm trường mới
 * vào kết quả báo giá thì Sales không tự thấy. Giá mua, giá vốn trọn gói, tên/mã nhà cung cấp, ô Excel
 * và ghi chú của nhà cung cấp không bao giờ đi ra. Chữ còn lại được quét để thay tên nhà cung cấp.
 */

// ---------- Mã tham chiếu lựa chọn (thay cho mã dịch vụ có tên nhà cung cấp) ----------

const REF_TTL_MS = 12 * 60 * 60 * 1000;
/** Khóa đặt trong env để mã vẫn dùng được sau khi khởi động lại; không đặt thì mỗi lần chạy một khóa mới */
const REF_KEY = process.env.K33_REF_SECRET?.trim()
  ? createHash('sha256').update(process.env.K33_REF_SECRET.trim()).digest()
  : randomBytes(32);

export interface OptionTarget {
  serviceCode: string;
  region: string;
}

export function sealOptionRef(target: OptionTarget, now = Date.now()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', REF_KEY, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify({ s: target.serviceCode, r: target.region, t: now }), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openOptionRef(ref: unknown, now = Date.now()): OptionTarget {
  const fail = () => new BadRequestException('Lựa chọn này đã cũ. Bấm "So sánh giá" lại rồi lưu phiếu.');
  if (typeof ref !== 'string' || ref.length < 40 || ref.length > 1000) throw fail();
  try {
    const raw = Buffer.from(ref, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', REF_KEY, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const json = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')) as { s: string; r: string; t: number };
    if (typeof json.s !== 'string' || typeof json.r !== 'string' || now - json.t > REF_TTL_MS) throw fail();
    return { serviceCode: json.s, region: json.r };
  } catch {
    throw fail();
  }
}

// ---------- Xóa tên nhà cung cấp khỏi chữ ----------

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Chữ chung ở cuối tên công ty: bỏ đi để bắt cả "KANGO" khi tên đầy đủ là "KANGO LOGISTICS"
const GENERIC_TAIL = /[\s_.,-]+(?:LOGISTICS?|EXPRESS|CARGO|CO\.?|LTD\.?|JSC|COMPANY)$/iu;

/**
 * Bộ thay tên nhà cung cấp (mã, tên đầy đủ, tên bỏ đuôi LOGISTICS/EXPRESS...) bằng chữ "nhà cung cấp".
 * Không lấy riêng phần đầu của mã ghép (NAM_DE → NAM, HONG_PHONG → HONG) vì trùng địa danh
 * như "Vân Nam", "Hồng Kông", "Việt Nam".
 */
export function makeNameScrubber(
  names: Array<string | null | undefined>,
  sheetNames: Array<string | null | undefined> = [],
): (text: string | null | undefined) => string | null {
  const hideSheets = makeSheetHider(sheetNames);
  const hideNames = makeSupplierHider(names);
  return (text) => (text == null ? null : hideNames(hideSheets(text.normalize('NFC'))));
}

/**
 * Tên sheet trong file của nhà cung cấp (vd "Giá KANGO 2026") có thể lộ nguồn giá.
 * Tên sheet hay là chữ chung ("UPS", "CHINA") nên không thay mọi chỗ, chỉ thay khi câu đang nói về sheet:
 * `sheet "…"`, `bảng cước "…"`, hoặc chữ Sheet đứng trước đúng một tên sheet có thật.
 */
function makeSheetHider(sheetNames: Array<string | null | undefined>): (text: string) => string {
  const known = [...new Set(sheetNames.map((n) => (n || '').normalize('NFC').trim()).filter((n) => n.length > 0))]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe);
  const quoted = /(?:bảng cước|sheet)\s*["“]([^"”]*)["”]/giu;
  const bare = known.length ? new RegExp(`sheet\\s+(?:${known.join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;
  return (text) => {
    const out = text.replace(quoted, 'bảng giá');
    return bare ? out.replace(bare, 'bảng giá') : out;
  };
}

function makeSupplierHider(names: Array<string | null | undefined>): (text: string) => string {
  const variants = new Set<string>();
  for (const raw of [...names, ...Object.keys(PARTNER_CATALOG), ...Object.values(PARTNER_CATALOG)]) {
    let n = (raw || '').normalize('NFC').trim();
    while (n.length >= 3) {
      variants.add(n);
      variants.add(n.replace(/_/g, ' '));
      const shorter = n.replace(GENERIC_TAIL, '').trim();
      if (shorter === n) break;
      n = shorter;
    }
  }
  // Tên dài thay trước để "ABC LOGISTICS" không còn sót chữ sau khi thay "ABC"
  const list = [...variants].sort((a, b) => b.length - a.length).map(escapeRe);
  if (list.length === 0) return (t) => t;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  return (text) => text.replace(re, 'nhà cung cấp');
}

type Scrub = ReturnType<typeof makeNameScrubber>;

// ---------- Từng loại kết quả ----------

interface RawAssumption {
  code?: string;
  messageVi?: string;
  message_vi?: string;
  priceImpact?: string;
  price_impact?: string;
}

const assumptionsView = (list: unknown, scrub: Scrub) =>
  (Array.isArray(list) ? (list as RawAssumption[]) : []).map((a) => ({
    code: a.code ?? '',
    messageVi: scrub(a.messageVi ?? a.message_vi ?? '') ?? '',
    price_impact: a.priceImpact ?? a.price_impact ?? 'UNKNOWN',
  }));

/** Tên dịch vụ cho người không xem giá vốn: tên hãng đã biết + kho/giao tận nơi + loại hàng, không in chữ của file. */
export function salesServiceName(serviceName: string | null | undefined, destZone: string | null | undefined): string {
  const texts = [destZone, serviceName];
  return [publicServiceName(texts), publicDeliveryScope(texts), publicCommodity(destZone)].filter(Boolean).join(' · ');
}

interface RawCompareOption {
  service_code: string;
  service_name: string;
  dest_zone: string;
  sheet_name?: string | null;
  region: string;
  currency: string;
  chargeable_weight_kg: number;
  markup_percent?: number;
  sell_price?: number | null;
  fuel_status: string;
  vat_note?: string | null;
  quote_status?: string;
  is_quotable: boolean;
  unquotable_reason: string | null;
  assumptions?: unknown;
  export_block_reason: string | null;
  customer_message: string | null;
  price_list_valid_to?: string | null;
  origin?: string | null;
}

export function salesCompareOption(o: RawCompareOption, scrub: Scrub) {
  return {
    // Chỉ dòng báo giá được mới có mã để lưu phiếu (dòng giữ chỗ "hãng không phục vụ" không có bảng cước thật)
    option_ref: o.is_quotable ? sealOptionRef({ serviceCode: o.service_code, region: o.region }) : null,
    service_name: salesServiceName(o.service_name, o.dest_zone),
    dest_zone: scrub(o.dest_zone) ?? '',
    // Tên sheet bị ẩn với người không xem giá vốn: gửi sẵn đường vận chuyển để không xếp hàng biển vào "Đường bay"
    transport_mode: transportModeOf(o.sheet_name, o.dest_zone),
    region: o.region,
    currency: o.currency,
    chargeable_weight_kg: o.chargeable_weight_kg,
    markup_percent: o.markup_percent ?? 0,
    sell_price: o.is_quotable ? (o.sell_price ?? null) : null,
    fuel_status: o.fuel_status,
    vat_note: o.vat_note ?? null,
    quote_status: o.quote_status ?? null,
    is_quotable: o.is_quotable,
    unquotable_reason: scrub(o.unquotable_reason),
    assumptions: assumptionsView(o.assumptions, scrub),
    export_block_reason: scrub(o.export_block_reason),
    customer_message: scrub(o.customer_message),
    price_list_valid_to: o.price_list_valid_to ?? null,
    origin: o.origin ?? null,
  };
}

export function salesCompareResponse(r: { target_date: string; matched_zones: string[]; markup_percent?: number; total_options: number; options: RawCompareOption[] }, scrub: Scrub) {
  return {
    target_date: r.target_date,
    matched_zones: r.matched_zones.map((z) => scrub(z) ?? ''),
    markup_percent: r.markup_percent ?? 0,
    total_options: r.total_options,
    options: r.options.map((o) => salesCompareOption(o, scrub)),
  };
}

interface RawSimulateResult {
  snapshot_code?: string;
  is_preview_unconfirmed?: boolean;
  service_name: string;
  region: string;
  currency?: string;
  weight_kg: number;
  dim_weight_kg?: number;
  chargeable_weight_kg?: number;
  markup_percent?: number;
  sell_price?: number | null;
  fuel_status: string;
  quote_status?: string;
  is_quotable: boolean;
  unquotable_reason?: string;
  assumptions?: unknown;
}

export function salesSimulateResult(r: RawSimulateResult, scrub: Scrub) {
  return {
    snapshot_code: r.snapshot_code,
    is_preview_unconfirmed: r.is_preview_unconfirmed ?? false,
    service_name: salesServiceName(r.service_name, null),
    region: r.region,
    currency: r.currency,
    weight_kg: r.weight_kg,
    dim_weight_kg: r.dim_weight_kg,
    chargeable_weight_kg: r.chargeable_weight_kg,
    markup_percent: r.markup_percent ?? 0,
    sell_price: r.is_quotable ? (r.sell_price ?? null) : null,
    fuel_status: r.fuel_status,
    quote_status: r.quote_status,
    is_quotable: r.is_quotable,
    unquotable_reason: scrub(r.unquotable_reason ?? null),
    assumptions: assumptionsView(r.assumptions, scrub),
  };
}

interface RawSnapshot {
  is_preview?: boolean;
  id: string;
  snapshot_code: string;
  region: string;
  actual_weight_kg: number;
  chargeable_weight_kg: number;
  level3_final: number | null;
  currency: string | null;
  unquotable_reason: string | null;
  is_quotable: boolean;
  export_block_reason: string | null;
  customer_view: unknown;
  created_at: string;
  customer_id?: string | null;
  customer_name?: string | null;
  created_by?: string | null;
  created_by_name?: string | null;
  request_payload?: Record<string, unknown>;
}

/** Thông tin người báo giá tự nhập được giữ lại; mã dịch vụ, mã nhà cung cấp, bảng nháp thì bỏ */
const REQUEST_FIELDS = ['weightKg', 'lengthCm', 'widthCm', 'heightCm', 'packageCount', 'itemCount', 'destinationZip', 'requireVat', 'shipDate', 'countryHint', 'commodityCode', 'quoteCurrency', 'quoteValidUntil', 'originLabel', 'markupPercent', 'customerId', 'customerName', 'createdBy'];

export function salesSnapshot(s: RawSnapshot, scrub: Scrub) {
  const req = s.request_payload ?? {};
  const request_payload = Object.fromEntries(REQUEST_FIELDS.filter((k) => k in req).map((k) => [k, req[k]]));
  return {
    is_preview: s.is_preview ?? false,
    id: s.id,
    snapshot_code: s.snapshot_code,
    region: s.region,
    actual_weight_kg: s.actual_weight_kg,
    chargeable_weight_kg: s.chargeable_weight_kg,
    // Bản lưu ghi giá bán (đã cộng lãi) ở level3_final
    level3_final: s.is_quotable ? s.level3_final : null,
    currency: s.currency,
    unquotable_reason: scrub(s.unquotable_reason),
    is_quotable: s.is_quotable,
    export_block_reason: scrub(s.export_block_reason),
    customer_view: s.customer_view,
    request_payload,
    customer_id: s.customer_id ?? null,
    customer_name: s.customer_name ?? null,
    created_by: s.created_by ?? null,
    created_by_name: s.created_by_name ?? null,
    created_at: s.created_at,
  };
}

interface RawCommodity {
  commodity_code: string | null;
  commodity_name_vi: string | null;
  /** Khóa danh mục đã tính từ tên lưu trong DB; tên hiện có thể là nhãn "MÃ (chưa duyệt)" */
  goods_key?: string | null;
  surcharge_unit?: string | null;
  tiers_json?: string | null;
}

/** Phụ thu tính theo món / chai / cái: phải nhập số lượng mới tính được giá */
function needsItemCount(c: RawCommodity): boolean {
  if (c.surcharge_unit === 'PER_ITEM') return true;
  try {
    return Boolean(c.tiers_json && (JSON.parse(c.tiers_json) as { requiresItemCount?: boolean }).requiresItemCount);
  } catch {
    return false;
  }
}

/**
 * Danh sách loại hàng để chọn: chỉ mã và tên, bỏ trùng; không có số tiền, đơn vị, nhà cung cấp hay ghi chú.
 * Chỉ kèm cờ "phải nhập số món / chai / cái" để màn So sánh giá hiện ô số lượng (mã dùng chung cho mọi đại lý
 * nên một đại lý tính theo món là phải hỏi).
 */
export function salesCommodities(list: RawCommodity[], scrub: Scrub) {
  const seen = new Map<
    string,
    {
      partner_id: string;
      commodity_code: string;
      commodity_name_vi: string;
      goods_key: string;
      surcharge_amount: number;
      surcharge_unit: string;
      needs_item_count: boolean;
    }
  >();
  for (const c of list) {
    if (!c.commodity_code) continue;
    // Một dòng cho mỗi loại hàng (mã + tên): hai đại lý trùng mã mà khác tên là hai loại hàng
    const key = c.goods_key || goodsKey(c.commodity_code, c.commodity_name_vi);
    const known = seen.get(key);
    if (known) {
      known.needs_item_count = known.needs_item_count || needsItemCount(c);
      continue;
    }
    seen.set(key, {
      partner_id: '',
      commodity_code: c.commodity_code,
      commodity_name_vi: scrub(c.commodity_name_vi) ?? c.commodity_code,
      goods_key: key,
      surcharge_amount: 0,
      surcharge_unit: '',
      needs_item_count: needsItemCount(c),
    });
  }
  return [...seen.values()];
}

/**
 * Lỗi Tính giá trả cho người không xem giá vốn (F237): mã dịch vụ chứa mã đại lý, nên thay bằng "này";
 * bỏ lời nhắc chọn bảng chưa duyệt (họ không chọn được bảng) và che tên đại lý/sheet còn sót.
 */
export function salesSimulateError(e: HttpException, serviceCode: string, scrub: (text: string) => string | null): HttpException {
  const raw = e.getResponse();
  const msg = typeof raw === 'string' ? raw : (raw as { message?: unknown }).message;
  if (typeof msg !== 'string') return e;
  const text = msg.split(serviceCode).join('này').replace(' Muốn tính thử trên bảng chưa duyệt, hãy chọn đúng bảng đó.', '');
  // Trả dạng { statusCode, message } như mọi lỗi khác: bộ lọc lỗi chung gửi nguyên getResponse() cho trình duyệt
  return new HttpException({ statusCode: e.getStatus(), message: scrub(text) ?? text }, e.getStatus());
}
