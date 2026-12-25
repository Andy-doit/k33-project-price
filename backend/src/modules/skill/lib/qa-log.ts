import { ConflictException, NotFoundException } from '@nestjs/common';
import { listApprovalBlockers } from '@modules/candidate/approval-blockers';
import type { PrismaService } from '@infrastructure/prisma/prisma.service';
import { safeJsonParse } from './shared';
import { vnDateTimeText } from '@domain/vn-date';
import { ruleLockedSheets } from '@modules/candidate/sheet-novelty';
import type { SuggestedOption } from '../skill.types';
import { decodeParserMeta } from '@modules/intake/intake.service';
import type { ExcelAiAnalysisOutcome } from '@infrastructure/ai-gateway/ai-gateway.service';

type SheetCoverage = NonNullable<ExcelAiAnalysisOutcome['coverage']>[number];

/** AI đọc đủ mọi dòng có chữ của sheet, không ô nào bị rút gọn */
export const aiReadFully = (c: SheetCoverage) =>
  !c.failed && !c.compacted && c.cutCells === 0 && c.noteRowsTotal !== null && c.noteRowsSent === c.noteRowsTotal;

/** Một câu nói AI được đọc bao nhiêu của sheet; nói thẳng khi chưa đủ */
export function coverageText(c: SheetCoverage): string {
  if (c.failed) return 'AI không đọc được sheet này';
  const parts: string[] = [];
  if (c.noteRowsTotal === null) {
    parts.push(`sheet mã vùng lớn: AI đọc ${c.rowsSent}/${c.rowsTotal} dòng mẫu (code đọc đủ các mã)`);
  } else {
    parts.push(`AI đọc ${c.noteRowsSent}/${c.noteRowsTotal} dòng có chữ`);
    const dataTotal = c.rowsTotal - c.noteRowsTotal;
    if (dataTotal > 0) parts.push(`dòng chỉ có số: ${c.rowsSent - (c.noteRowsSent ?? 0)}/${dataTotal} (code đã đọc đủ)`);
  }
  if (c.cutCells > 0) parts.push(`${c.cutCells} ô chữ quá dài bị rút gọn`);
  if (c.compacted) parts.push('lần thử lại chỉ gửi được bản rút gọn: AI đọc CHƯA ĐỦ');
  return parts.join('; ');
}

/** Câu do AI đọc file đặt ra; các câu khác do máy đọc theo quy tắc cố định. */
const AI_KEY = /^(AI_CONFLICT|AI_ALERT|AI_POLICY|AI_PARTIAL_SCAN|AI_AUDIT)(:|$)/;

const ACTION_VI: Record<string, string> = {
  DROP_PRICE_CELL: 'Bỏ ô giá khỏi bảng giá',
  SET_SHEET_CURRENCY: 'Đặt loại tiền cho sheet',
  SET_SHEET_DIM: 'Đặt hệ số quy đổi thể tích (DIM)',
  SET_EFFECTIVE_DATE: 'Đặt ngày hiệu lực',
  SET_FX_RATES: 'Đặt tỷ giá quy đổi',
  SET_FUEL: 'Đặt phụ phí xăng dầu',
  SET_VAT: 'Đặt VAT',
  SET_SURCHARGE_AMOUNT: 'Duyệt / sửa phụ phí',
  REVIEW_RULE: 'Duyệt / giữ quy tắc',
  HOLD_UNREAD: 'Giữ lại phần máy chưa đọc được',
  ADD_FLAT_BANDS: 'Thêm mốc giá',
  DROP_SHEET: 'Bỏ cả sheet',
  ACK_ALERT: 'Chỉ ghi nhận, không đổi số nào trong bảng giá',
  SET_WEIGHT_STEP: 'Đặt bước làm tròn cân',
  SET_MIN_BILLABLE: 'Đặt cân tối thiểu',
  SET_BILL_LIMIT: 'Đặt giới hạn cân',
  SET_REMOTE_DUPLICATE: 'Chọn mức vùng xa khi trùng',
  HOLD_QUOTE: 'Khóa báo giá tới khi chốt (sheet đã hỏi, hoặc cả bảng nếu câu không gắn sheet)',
};

/** Trường nội bộ trong payload không cần đưa vào biên bản */
const HIDDEN_KEYS = new Set(['action', 'option_value', 'note', 'summary_vi', 'interpreted_by', 'status', 'override', 'hold_quote']);

export interface QaLogQuestion {
  sheet: string | null;
  cell: string | null;
  asked_by: 'AI' | 'MÁY';
  required: boolean;
  question: string;
  reason: string | null;
  options: { label: string; suggested: boolean }[];
  status: 'OPEN' | 'ANSWERED' | 'SKIPPED';
  answer: string | null;
  answered_by: string | null;
  answered_at: string | null;
  /** Câu trả lời lấy lại từ bộ nhớ của đại lý (file trước), không phải người vừa bấm */
  from_skill: boolean;
  applied: { action: string; details: Record<string, unknown>; understood_by: 'AI' | 'MÁY' | null } | null;
}

export interface QaLog {
  file: string;
  partner: string;
  batch_code: string;
  batch_status: string | null;
  uploaded_at: string | null;
  effective_from: string | null;
  price_rows: number;
  exported_at: string;
  totals: { questions: number; answered: number; open: number; open_required: number };
  questions: QaLogQuestion[];
  price_changes: { field: string; from: string | null; to: string | null; rows: number; reason: string | null; by: string }[];
  surcharges: {
    sheet: string | null;
    kind: string;
    zone: string | null;
    amount: number;
    unit: string;
    currency: string;
    status: string;
    note: string | null;
    by: string | null;
  }[];
  confirmed_cells: number;
  /** AI được đọc bao nhiêu mỗi sheet; null = không dùng AI hoặc bản đọc cũ chưa ghi */
  ai_reading: Array<{ sheet: string; full: boolean; text: string }> | null;
  /** Sheet báo giá thật đang chặn (câu quy tắc còn mở hoặc chờ đại lý): Sales chưa báo được */
  locked_sheets: string[];
  /** Cách tính đang áp trên các dòng giá, gom theo sheet: đúng các giá trị bộ tính giá sẽ dùng */
  sheet_settings: {
    sheet: string;
    rows: number;
    currency: string | null;
    fuel: string;
    vat: string;
    dim_divisor: number | null;
  }[];
  /** Kết quả cuối: Basic All-in từng dịch vụ, tính bằng đúng bộ tính báo giá */
  final_prices: QaLogService[];
}

export interface QaLogService {
  service_code: string;
  sheet: string;
  service_name: string;
  dest_zone: string;
  region: string;
  currency: string | null;
  fees_used: string[];
  fees_pending: number;
  rows: {
    weight_label: string;
    base: number | null;
    fuel: number | null;
    other: number | null;
    vat: number | null;
    allin: number | null;
    lock_reason: string | null;
    cell: string | null;
    /** Ghi chú khi "Cước gốc" khác số trong ô: giá theo kg đã nhân cân, hoặc báo giá tạm dùng giá mốc nhẹ hơn */
    file_note?: string | null;
  }[];
}

const taxText = (status: string | null, pct: number | null) =>
  status === 'INCLUDED' ? 'Đã gồm trong giá' : status === 'EXCL' ? (pct === null ? 'Chưa gồm, chưa có mức %' : `Cộng thêm ${pct}%`) : 'Chưa rõ';

/** Bảng đã duyệt (hoặc đã qua duyệt) thì xuất được ngay */
const EXPORTABLE = new Set(['APPROVED', 'ACTIVE', 'SCHEDULED', 'SUPERSEDED']);

/**
 * Biên bản chỉ xuất khi bảng giá đã chỉnh sửa xong: đã duyệt, hoặc đang chờ duyệt mà không còn việc nào
 * (đúng điều kiện của nút Duyệt). Còn việc thì báo 409 kèm danh sách, để không đưa bản dở cho AI khác đối chiếu.
 */
export async function assertQaLogReady(prisma: PrismaService, batchId: string): Promise<void> {
  const batch = await prisma.candidateBatch.findUnique({
    where: { id: batchId },
    select: { id: true, receiptId: true, totalRowsExtracted: true, parserVersion: true, batchStatus: true },
  });
  if (!batch) throw new NotFoundException('Không tìm thấy đợt bảng giá!');
  if (EXPORTABLE.has(batch.batchStatus ?? '')) return;
  if (batch.batchStatus !== 'PENDING_REVIEW') {
    throw new ConflictException('Bảng giá này chưa đọc xong hoặc đã bị từ chối, chưa xuất biên bản được.');
  }
  const blockers = await listApprovalBlockers(prisma, batch);
  if (blockers.length) {
    throw new ConflictException(`Chưa xuất được biên bản: bảng giá còn việc chưa xong. ${blockers.map((b) => b.message).join(' ')}`);
  }
}

/** Giá đọc từ file theo sheet và ô, để biên bản nói rõ chỗ nào báo giá đang dùng số khác file */
export async function fileRatesOf(prisma: PrismaService, batchId: string): Promise<Map<string, { rate: number; perKg: boolean }>> {
  const items = await prisma.candidateItem.findMany({
    where: { batchId },
    select: { sourceSheetName: true, sourceCellAddress: true, baseRate: true, rateUnit: true },
  });
  return new Map(items.map((i) => [`${i.sourceSheetName}|${i.sourceCellAddress}`, { rate: i.baseRate, perKg: i.rateUnit === 'PER_KG' }]));
}

/** So "Cước gốc" bộ tính giá dùng với số trong ô; trả lời vì sao khác (null = giống) */
export function fileNote(base: number | null, weightLabel: string, inFile: { rate: number; perKg: boolean } | undefined): string | null {
  if (!inFile || base === null) return null;
  const kg = Number.parseFloat(weightLabel.replace(',', '.'));
  if (inFile.perKg) {
    const expected = inFile.rate * kg;
    return Math.abs(expected - base) < 1
      ? `Giá theo kg: file ghi ${inFile.rate}/kg × ${kg} kg`
      : `Giá theo kg: file ghi ${inFile.rate}/kg; báo giá đang dùng ${base} (khác ${inFile.rate} × ${kg} kg, chờ xác nhận)`;
  }
  return Math.abs(inFile.rate - base) < 1 ? null : `File ghi ${inFile.rate}; báo giá đang tạm dùng giá mốc nhẹ hơn (nặng hơn mà rẻ hơn, chờ xác nhận)`;
}

/** Đọc lại toàn bộ hỏi đáp của một đợt bảng giá, không ghi gì. */
export async function buildQaLog(prisma: PrismaService, batchId: string): Promise<QaLog> {
  const batch = await prisma.candidateBatch.findUnique({ where: { id: batchId }, include: { receipt: true } });
  if (!batch) throw new NotFoundException('Không tìm thấy đợt bảng giá!');

  const [rows, edits, rules, reviews, settings, locked] = await Promise.all([
    prisma.clarificationQuestion.findMany({ where: { batchId }, orderBy: [{ createdAt: 'asc' }, { questionKey: 'asc' }] }),
    prisma.candidateEditLog.groupBy({
      by: ['fieldName', 'oldValue', 'newValue', 'reason', 'editedBy'],
      where: { batchId },
      _count: { _all: true },
    }),
    prisma.surchargeRule.findMany({
      where: { receiptId: batch.receiptId, verifiedAt: { not: null } },
      orderBy: [{ sourceSheetName: 'asc' }, { ruleCategory: 'asc' }],
    }),
    prisma.findingReview.count({ where: { batchId } }),
    prisma.candidateItem.groupBy({
      by: ['sourceSheetName', 'currency', 'fuelStatus', 'fuelRatePercent', 'vatStatus', 'vatRatePercent', 'dimDivisor'],
      where: { batchId },
      _count: { _all: true },
      _min: { sourceSheetIndex: true },
    }),
    ruleLockedSheets(prisma, batchId),
  ]);

  const questions: QaLogQuestion[] = rows.map((row) => {
    const options = safeJsonParse<SuggestedOption[]>(row.suggestedOptionsJson, []);
    const payload = safeJsonParse<Record<string, unknown>>(row.answerPayloadJson, {});
    const action = typeof payload.action === 'string' ? payload.action : null;
    const details = Object.fromEntries(Object.entries(payload).filter(([k, v]) => !HIDDEN_KEYS.has(k) && v !== null && v !== ''));
    const understood = payload.interpreted_by === 'AI' ? 'AI' : payload.interpreted_by ? 'MÁY' : null;
    return {
      sheet: row.targetSheet,
      cell: row.targetCellOrRef,
      asked_by: AI_KEY.test(row.questionKey) ? 'AI' : 'MÁY',
      required: row.severity === 'BLOCKER',
      question: row.questionVi,
      reason: row.contextVi,
      options: options.map((o) => ({ label: o.label, suggested: Boolean(o.suggested) })),
      status: row.status as QaLogQuestion['status'],
      answer: row.answerRaw,
      answered_by: row.answeredBy,
      answered_at: row.answeredAt,
      from_skill: Boolean(row.answeredBy?.includes(' · theo ')),
      applied: row.status === 'OPEN' || !action ? null : { action: ACTION_VI[action] ?? action, details, understood_by: understood },
    };
  });
  // Câu còn mở lên trước để người đọc thấy ngay phần chưa chốt; giữ thứ tự sheet trong từng nhóm
  questions.sort((a, b) => Number(a.status !== 'OPEN') - Number(b.status !== 'OPEN') || (a.sheet ?? '').localeCompare(b.sheet ?? ''));

  const open = questions.filter((q) => q.status === 'OPEN');
  return {
    file: batch.receipt.sourceFilename,
    partner: batch.receipt.partnerName,
    batch_code: batch.batchCode,
    batch_status: batch.batchStatus,
    uploaded_at: batch.receipt.receivedAt,
    effective_from: batch.effectiveFrom,
    price_rows: batch.totalRowsExtracted ?? 0,
    exported_at: new Date().toISOString(),
    totals: {
      questions: questions.length,
      answered: questions.length - open.length,
      open: open.length,
      open_required: open.filter((q) => q.required).length,
    },
    questions,
    price_changes: edits
      .map((e) => ({ field: e.fieldName, from: e.oldValue, to: e.newValue, rows: e._count._all, reason: e.reason, by: e.editedBy }))
      .sort((a, b) => b.rows - a.rows),
    surcharges: rules.map((r) => ({
      sheet: r.sourceSheetName,
      kind: r.ruleCategory,
      zone: r.zoneType,
      amount: r.surchargeAmount,
      unit: r.surchargeUnit,
      currency: r.currency,
      status: r.ruleStatus,
      note: r.evidenceNotes,
      by: r.verifiedBy,
    })),
    confirmed_cells: reviews,
    ai_reading: (() => {
      const meta = decodeParserMeta(batch.parserVersion);
      if (!meta.aiUsed || !meta.aiCoverage) return null;
      return meta.aiCoverage.map((c) => ({ sheet: c.sheet, full: aiReadFully(c), text: coverageText(c) }));
    })(),
    locked_sheets: locked,
    sheet_settings: settings
      .sort((a, b) => (a._min.sourceSheetIndex ?? 0) - (b._min.sourceSheetIndex ?? 0) || b._count._all - a._count._all)
      .map((g) => ({
        sheet: g.sourceSheetName,
        rows: g._count._all,
        currency: g.currency,
        fuel: taxText(g.fuelStatus, g.fuelRatePercent),
        vat: taxText(g.vatStatus, g.vatRatePercent),
        dim_divisor: g.dimDivisor,
      })),
    final_prices: [],
  };
}

const FIELD_VI: Record<string, string> = {
  fuel_status: 'Phụ phí xăng dầu (PPXD)',
  fuel_rate_percent: '% PPXD',
  vat_status: 'VAT',
  vat_rate_percent: '% VAT',
  currency: 'Loại tiền',
  dim_divisor: 'Hệ số DIM',
  weight_step: 'Bước làm tròn cân',
};
/** Nhãn cũ trong lịch sử sửa ghi "AI Checklist" cả khi người dùng chỉ chọn sẵn: biên bản không được nói AI đã làm */
const editReason = (reason: string | null) => reason?.replace(/^AI Checklist:\s*/, 'Theo câu trả lời: ') ?? null;
const who = (name: string | null) => (name === 'SYSTEM_EXTRACTOR' ? 'Máy (tự chốt từ file gốc)' : name);

const STATUS_VI: Record<string, string> = { OPEN: 'Chưa trả lời', ANSWERED: 'Đã trả lời', SKIPPED: 'Bỏ qua' };
const RULE_STATUS_VI: Record<string, string> = { ACTIVE: 'Áp dụng', APPROVED: 'Đã duyệt', HOLD: 'Giữ lại (không tự báo giá)' };

const cell = (v: unknown) => String(v ?? '—').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const detailText = (d: Record<string, unknown>) =>
  Object.entries(d)
    .map(([k, v]) => `${k} = ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join('; ');

/** Bản đọc được cho người và cho AI khác đối chiếu. */
export function qaLogMarkdown(log: QaLog): string {
  const out: string[] = [];
  out.push(`# Biên bản đọc bảng giá: hỏi đáp và kết quả cuối`, '');
  out.push(`- File: ${log.file}`);
  out.push(`- Đại lý: ${log.partner}`);
  out.push(`- Mã đợt: ${log.batch_code} (${log.batch_status ?? '—'})`);
  // Giờ trong DB là UTC: biên bản cho người đọc ghi theo giờ Việt Nam
  out.push(`- Nạp lúc: ${vnDateTimeText(log.uploaded_at) ?? '—'} (giờ VN) · Ngày hiệu lực: ${log.effective_from ?? 'chưa chốt'}`);
  out.push(`- Số dòng giá đọc được: ${log.price_rows}`);
  out.push(`- Xuất lúc: ${vnDateTimeText(log.exported_at)} (giờ VN)`, '');
  out.push(
    `Tổng ${log.totals.questions} câu: đã trả lời ${log.totals.answered}, còn ${log.totals.open} (trong đó ${log.totals.open_required} câu bắt buộc).`,
    '',
  );
  if (log.ai_reading) {
    out.push('## AI đã đọc những gì', '');
    out.push('Giá do code đọc đủ mọi ô. AI chỉ đọc thêm phần chữ (ghi chú, chính sách) để đặt câu hỏi:', '');
    for (const r of log.ai_reading) out.push(`- ${r.sheet}: ${r.text}${r.full ? '' : ' · CHƯA ĐỦ'}`);
    out.push('');
  }
  out.push(
    '> Cách đọc: "Ai hỏi" = MÁY (máy đọc theo quy tắc cố định) hoặc AI (AI đọc file). "Áp dụng" là việc hệ thống đã làm với bảng giá sau câu trả lời. "Chỉ ghi nhận" nghĩa là câu trả lời được lưu lại nhưng không đổi con số nào.',
    '',
  );

  log.questions.forEach((q, i) => {
    out.push(`## ${i + 1}. ${q.sheet ? `[${q.sheet}] ` : ''}${q.question.replace(/\s+/g, ' ').trim()}`, '');
    out.push(`- Ai hỏi: ${q.asked_by} · ${q.required ? 'Bắt buộc' : 'Nên trả lời'}${q.cell ? ` · Ô/nguồn: ${q.cell}` : ''}`);
    if (q.reason) out.push(`- Vì sao hỏi: ${q.reason.replace(/\s+/g, ' ').trim()}`);
    if (q.options.length) out.push(`- Lựa chọn đưa ra: ${q.options.map((o) => `${o.label}${o.suggested ? ' (gợi ý sẵn)' : ''}`).join(' | ')}`);
    out.push(`- Trạng thái: ${STATUS_VI[q.status] ?? q.status}`);
    if (q.status !== 'OPEN') {
      out.push(`- Trả lời: ${q.answer ?? '—'}`);
      out.push(`- Người trả lời: ${who(q.answered_by) ?? '—'}${q.from_skill ? ' (tự trả lời theo câu đã chốt ở file trước)' : ''} · ${vnDateTimeText(q.answered_at) ?? ''}`);
    }
    if (q.applied) {
      const how = q.applied.understood_by ? ` · Câu gõ tay được ${q.applied.understood_by === 'AI' ? 'AI' : 'máy'} hiểu` : '';
      const extra = detailText(q.applied.details);
      out.push(`- Áp dụng: ${q.applied.action}${extra ? ` (${extra})` : ''}${how}`);
    }
    out.push('');
  });

  out.push(`## Thay đổi đã ghi vào các dòng giá`, '');
  if (!log.price_changes.length) out.push('Không có thay đổi nào.', '');
  else {
    out.push('| Trường | Cũ | Mới | Số dòng | Lý do | Người làm |', '|---|---|---|---:|---|---|');
    for (const c of log.price_changes) out.push(`| ${cell(FIELD_VI[c.field] ?? c.field)} | ${cell(c.from)} | ${cell(c.to)} | ${c.rows} | ${cell(editReason(c.reason))} | ${cell(who(c.by))} |`);
    out.push('');
  }

  out.push(`## Phụ phí đã được xác nhận`, '');
  if (!log.surcharges.length) out.push('Chưa có phụ phí nào được xác nhận.', '');
  else {
    out.push('| Sheet | Loại | Vùng | Số tiền | Đơn vị | Tiền | Trạng thái | Ghi chú |', '|---|---|---|---:|---|---|---|---|');
    for (const s of log.surcharges)
      out.push(
        `| ${cell(s.sheet)} | ${cell(s.kind)} | ${cell(s.zone)} | ${s.amount} | ${cell(s.unit)} | ${cell(s.currency)} | ${cell(RULE_STATUS_VI[s.status] ?? s.status)} | ${cell(s.note)} |`,
      );
    out.push('');
  }

  out.push(`Ô nguồn người kiểm đã xác nhận đúng: ${log.confirmed_cells}.`, '');

  out.push(`## Cách tính đang áp cho từng sheet`, '');
  out.push('Giá trị bộ tính giá đang dùng trên các dòng giá (sau mọi câu trả lời). Một sheet có nhiều dòng ở đây nghĩa là các nhóm dòng trong sheet đang tính khác nhau.', '');
  out.push('| Sheet | Số dòng | Tiền | PPXD | VAT | Hệ số DIM |', '|---|---:|---|---|---|---:|');
  for (const g of log.sheet_settings)
    out.push(`| ${cell(g.sheet)} | ${g.rows} | ${cell(g.currency)} | ${cell(g.fuel)} | ${cell(g.vat)} | ${cell(g.dim_divisor)} |`);
  out.push('');

  const quotable = log.final_prices.reduce(
    (n, s) => n + (log.locked_sheets.some((l) => l.toLowerCase() === s.sheet.toLowerCase()) ? 0 : s.rows.filter((r) => r.allin !== null).length),
    0,
  );
  const total = log.final_prices.reduce((n, s) => n + s.rows.length, 0);
  out.push(`## Kết quả cuối: bảng giá Basic All-in (giá vốn)`, '');
  out.push(
    `${log.final_prices.length} dịch vụ, ${total} mức cân; khi bảng đã duyệt, Sales báo được ${quotable} mức. All-in = Cước gốc + PPXD + Phí khác (phụ phí bắt buộc đã duyệt) + VAT. Phí có điều kiện (vùng xa, mặt hàng) không tính ở đây. Mức nào thiếu thông tin thì ghi lý do, không ra số. Số tiền ghi theo loại tiền của dịch vụ, không làm tròn.`,
    '',
  );
  const isLocked = (sheet: string) => log.locked_sheets.some((l) => l.toLowerCase() === sheet.toLowerCase());
  if (log.locked_sheets.length)
    out.push(
      `**Đang khóa báo giá:** ${log.locked_sheets.join(', ')}: còn câu quy tắc chưa trả lời hoặc đang chờ đại lý. Bảng của các sheet này là giá tính thử; Sales chưa báo được cho tới khi mở khóa.`,
      '',
    );
  for (const svc of log.final_prices) {
    out.push(`### ${svc.sheet} · ${svc.dest_zone || svc.service_name} (${svc.currency ?? '—'})${isLocked(svc.sheet) ? ' · ĐANG KHÓA' : ''}`, '');
    out.push(`Mã dịch vụ: ${svc.service_code} · Vùng: ${svc.region || '—'}${svc.fees_used.length ? ` · Phí khác đã cộng: ${svc.fees_used.join(', ')}` : ''}${svc.fees_pending ? ` · ${svc.fees_pending} phụ phí bắt buộc chưa duyệt (chưa cộng)` : ''}`, '');
    out.push('| Kg | Cước gốc | PPXD | Phí khác | VAT | All-in | Ô nguồn | Ghi chú |', '|---|---:|---:|---:|---:|---:|---|---|');
    for (const r of svc.rows)
      // Mức bị khóa: phí chưa tính được, ghi "—" thay cho 0 để không bị đọc thành "không có phí"
      out.push(
        r.lock_reason
          ? `| ${cell(r.weight_label)} | ${cell(r.base)} | — | — | — | — | ${cell(r.cell)} | ${cell(`Khóa: ${r.lock_reason}`)} |`
          : `| ${cell(r.weight_label)} | ${cell(r.base)} | ${cell(r.fuel)} | ${cell(r.other)} | ${cell(r.vat)} | ${cell(r.allin)} | ${cell(r.cell)} | ${cell(r.file_note ?? '')} |`,
      );
    out.push('');
  }
  return out.join('\n');
}
