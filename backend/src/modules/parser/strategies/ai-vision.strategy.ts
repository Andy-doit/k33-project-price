import { Injectable } from '@nestjs/common';
import { normalizeCurrencyCode } from '../money-text';
import { AiGatewayService, VisionExtractionResult } from '@infrastructure/ai-gateway/ai-gateway.service';
import { detectRegion } from './excel/cells';
import type { StandardParsedItem } from '../parser.dispatcher';
import type { ExtractedSurchargeRule } from './excel/types';
import { visionFeeRules } from './vision-fees';

export interface VisionParseOutcome {
  items: StandardParsedItem[];
  aiUsed: boolean;
  aiStatus: string;
  aiWarning?: string;
  effectiveFromHint?: string;
  surcharges?: ExtractedSurchargeRule[];
}

const UNITS = ['PER_SHIPMENT', 'PER_KG', 'PER_STEP'] as const;
type Unit = (typeof UNITS)[number];

interface Row {
  table: string;
  column: string;
  unit: Unit;
  from: number;
  to: number;
  step: number;
  price: number;
  source: VisionExtractionResult['rows'][number];
}

const slug = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'D').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase();

/**
 * Dựng mốc cân từ những gì AI đọc trên ảnh. AI chỉ chép lại chữ và số; quy tắc ghép mốc do code làm,
 * dòng nào không đủ thông tin để tính giá thì bỏ và báo, không đoán.
 */
export function visionItems(
  result: VisionExtractionResult,
  partnerId: string,
  partnerName: string,
  provenanceType: 'IMAGE_BBOX' | 'PDF_PAGE',
): { items: StandardParsedItem[]; problems: string[]; surcharges: ExtractedSurchargeRule[]; effectiveFromHint?: string } {
  const notes = result.notes ?? {};
  const problems: string[] = [];
  const rows: Row[] = [];
  for (const source of result.rows) {
    const unit = source.unit as Unit;
    const from = Number(source.weight_from);
    // "1001+", ">3000kg": không có trần cân, dùng cùng quy ước 99999 như bảng Excel
    const openEnded = unit === 'PER_KG' && from > 0 && !(Number(source.weight_to) >= from) && /\+|>|≥|trở lên/i.test(source.raw_text ?? '');
    const to = openEnded ? 99999 : Number(source.weight_to);
    const price = Number(source.base_rate);
    const column = String(source.column_header ?? '').trim();
    if (!UNITS.includes(unit) || !column || !(price > 0) || !Number.isFinite(from) || !Number.isFinite(to) || (unit !== 'PER_STEP' && to < from)) {
      problems.push(`Bỏ dòng "${source.raw_text ?? '?'}": thiếu tên cột, đơn vị tính hoặc số`);
      continue;
    }
    rows.push({ table: String(source.table_title ?? '').trim(), column, unit, from, to, step: Number(source.step_kg) || 1, price, source });
  }

  // Gom theo cột: AI hay coi tiêu đề mục ("HÀNG NẶNG TRÊN 30KG") là một bảng riêng.
  // Chỉ tách theo tên bảng khi cùng một cột có hai giá cho một mốc cân (tức là thật sự hai bảng).
  const groupBy = (list: Row[], key: (row: Row) => string) =>
    list.reduce((map, row) => map.set(key(row), [...(map.get(key(row)) ?? []), row]), new Map<string, Row[]>());
  const columns = [...groupBy(rows, (r) => r.column).values()].flatMap((group) => {
    const bands = new Set(group.map((r) => `${r.unit}:${r.from}:${r.to}`));
    return bands.size === group.length
      ? [{ group, splitByTable: false }]
      : [...groupBy(group, (r) => r.table).values()].map((part) => ({ group: part, splitByTable: true }));
  });

  const items: StandardParsedItem[] = [];
  const country = String(result.destination_country ?? '').trim();
  const vatStatus = notes.vat_status === 'INCLUDED' || notes.vat_status === 'EXCL' ? notes.vat_status : 'UNKNOWN';
  const vatPercent = vatStatus === 'EXCL' && Number(notes.vat_percent) > 0 ? Number(notes.vat_percent) : null;

  for (const { group, splitByTable } of columns) {
    const fixed = group.filter((r) => r.unit === 'PER_SHIPMENT').sort((a, b) => a.to - b.to);
    const perKg = group.filter((r) => r.unit === 'PER_KG').sort((a, b) => a.from - b.from);
    const steps = group.filter((r) => r.unit === 'PER_STEP');
    const { table, column } = group[0];
    const bands: Row[] = [];

    fixed.forEach((row, i) => bands.push({ ...row, from: i === 0 ? 0 : fixed[i - 1].to }));
    bands.push(...perKg);
    for (const row of steps) {
      // Cộng dồn chỉ tính được khi biết giá mốc đầu và biết dừng ở đâu
      const last = fixed[fixed.length - 1];
      const above = last ? perKg.find((r) => r.from > last.to) : undefined;
      const to = above ? above.from - row.step : row.to > (last?.to ?? Infinity) ? row.to : 0;
      if (!last || to < last.to + row.step || steps.length > 1) {
        problems.push(`Cột "${column}": chưa tính được dòng "${row.source.raw_text ?? 'kg tiếp theo'}"`);
        continue;
      }
      bands.push({ ...row, from: last.to + row.step, to });
    }

    const seen = new Set<string>();
    if (bands.some((r) => { const k = `${r.unit}:${r.from}:${r.to}`; const dup = seen.has(k); seen.add(k); return dup; })) {
      problems.push(`Cột "${column}" có hai giá cho cùng một mốc cân, AI chưa phân biệt được: không lấy cột này`);
      continue;
    }

    const service = [country, table].filter(Boolean).join(' · ');
    for (const row of bands) {
      items.push({
        partnerId,
        partnerName,
        // Cột bị tách vì hai bảng cùng tên cột có giá khác nhau: tên bảng phải vào mã, nếu không hai bảng chung một mã
        serviceCode: [partnerId, slug(country || table || 'IMG'), splitByTable && country ? slug(table) : '', slug(column)].filter(Boolean).join('_').slice(0, 60),
        serviceName: `${partnerName} · ${service || 'Bảng cước từ ảnh'} (${column})`,
        regionCode: detectRegion(country.toUpperCase(), ''),
        destZone: column,
        weightFrom: row.from,
        weightTo: row.to,
        weightStep: row.unit === 'PER_STEP' ? row.step : undefined,
        rateUnit: row.unit,
        currency: normalizeCurrencyCode(row.source.currency),
        baseRate: row.price,
        fuelStatus: row.source.fuel_status || 'UNKNOWN',
        vatStatus,
        vatRatePercent: vatPercent,
        dimDivisor: Number(notes.dim_divisor) > 0 ? Number(notes.dim_divisor) : undefined,
        provenanceType,
        sourceSheetOrPage: `Ảnh · ${country || table || 'trang 1'}`,
        sourceBoundingBox: JSON.stringify(row.source.bounding_box ?? [0, 0, 0, 0]),
        rawTextValue: row.source.raw_text || String(row.price),
        footnoteText: `AI đọc từ ảnh, cần đối chiếu${notes.vat_quote ? ` · VAT: "${notes.vat_quote}"` : ''}`,
      });
    }
  }

  // Phụ phí trên ảnh: dòng có một mức thu rõ thành loại hàng & phụ thu chờ duyệt, còn lại là lưu ý chưa cộng.
  // Phí ghi trên ảnh áp cho mọi bảng của ảnh: ảnh không ghi nước mà có nhiều bảng (mỗi bảng một sheet) thì mỗi bảng
  // một bộ phí, nếu không phí chỉ áp được cho bảng đầu (máy so tên sheet của phí với tên sheet của giá).
  // Các bộ dùng chung mã (theo các bảng của ảnh): So sánh giá chọn một phí là mọi bảng của ảnh ra giá
  const sheets = [...new Set(items.map((item) => item.sourceSheetOrPage ?? 'Ảnh'))];
  const codeScope = sheets.length > 1 ? [...sheets].sort().join('|') : undefined;
  const surcharges: ExtractedSurchargeRule[] = (sheets.length > 0 ? sheets : ['Ảnh']).flatMap((sourceSheetName) =>
    visionFeeRules(notes.extra_fees, { partnerId, targetRegion: detectRegion(country.toUpperCase(), ''), sourceSheetName, codeScope }),
  );

  const date = String(notes.effective_date ?? '');
  return { items, problems, surcharges, effectiveFromHint: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined };
}

@Injectable()
export class AiVisionParserStrategy {
  constructor(private readonly aiGateway: AiGatewayService) {}

  /**
   * Bóc tách bảng cước từ ảnh chụp hoặc file PDF scan qua Multimodal Vision AI.
   * Tuân thủ 08_AGENT-01 & Rule BE-32:
   * - Không bao giờ sinh dữ liệu Mock giả khi thiếu API key hoặc AI lỗi.
   * - Không tự ý tính toán ALL-IN hay duyệt giá.
   */
  public async parseImageBuffer(
    buffer: Buffer,
    mimeType: string,
    partnerName: string = 'ĐỐI TÁC ẢNH',
    partnerId: string = 'AI_VISION',
  ): Promise<VisionParseOutcome> {
    const result = await this.aiGateway.extractRateTableFromImage(buffer, mimeType);
    const failed = (message?: string): VisionParseOutcome => ({
      items: [],
      aiUsed: false,
      aiStatus: result.status,
      aiWarning: message || 'AI Vision chưa sẵn sàng nên chưa thể đọc file ảnh/PDF. Hệ thống không sinh dữ liệu giả.',
    });
    if (result.status !== 'SUCCESS' || result.rows.length === 0) return failed(result.errorMessage);

    const mapped = visionItems(result, partnerId, partnerName, mimeType === 'application/pdf' ? 'PDF_PAGE' : 'IMAGE_BBOX');
    if (mapped.items.length === 0) return failed(mapped.problems.join(' · '));
    return {
      items: mapped.items,
      aiUsed: true,
      aiStatus: 'SUCCESS',
      aiWarning: mapped.problems.length ? mapped.problems.join(' · ') : undefined,
      effectiveFromHint: mapped.effectiveFromHint,
      surcharges: mapped.surcharges,
    };
  }
}
