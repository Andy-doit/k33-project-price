import { Prisma } from '@prisma/client';
import { goodsKey } from '@domain/goods-key';
import { parseViolationReasons } from '@domain/violation-reasons';
import { vnStamp } from '@domain/vn-date';
import { quoteCoverage, type CoverageContext } from '@domain/quote-coverage';
import { destinationMatch, isNorthCaliOutside, sheetNamesCountry, zipFilter, zipNotServedMessage } from '@domain/destination';
import { europeanColumnServes, europeanNames } from '@domain/europe';
import { codeSpellings, zonedColumn, zoneTableServesSheet } from '@domain/postcode-zone';
import { namesCountry, zonesForRate, type CountryZoneRow } from '@domain/country-zone-match';
import { englishCountryName, labelServes } from '@domain/zone-label-countries';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { AiGatewayService } from '@infrastructure/ai-gateway/ai-gateway.service';
import {
  DomainPricingEngine,
  buildRemoteZipLookupKeys,
  resolvePostalRegion,
} from '@domain/pricing-engine.service';
import { randomUUID as uuidv4 } from 'crypto';
import { decodeParserMeta } from '@modules/intake/intake.service';
import { applySheetFixedFx } from '@domain/sheet-fx';
import { buildCustomerView, filterByAskedGoods, isLocalDelivery } from './customer-view';
import { buildCustomerMessage, MISSING_COST_CODES, quoteValidUntil, vnToday } from './customer-message';
import { originFromTitleLines, originOf, ORIGIN_LABEL, type Origin } from '@domain/origin';
import { exportBlockReason } from '@domain/export-gate';
import { ruleLockedSheets } from '@modules/candidate/sheet-novelty';
import { AI_AUDIT_PREFIX, holdsQuote } from '@modules/skill/lib/ai-audit-options';
import { safeJsonParse } from '@modules/skill/lib/shared';
import { PARTNER_CATALOG } from '@domain/partner-code';
import { compareOptions, topPerCurrency } from './option-order';
import { addPercent } from '@domain/percent';
import { applyManualFees, quoteVatMode, type ManualFeeInput } from '@domain/manual-fees';
import {
  QuoteRequestModel,
  CandidateItemModel,
  SurchargeCommodityModel,
  RemoteZipcodeModel,
  MandatoryFeeModel,
  CalculateQuoteOptions,
  QuoteAssumption,
  MayIncurFee,
  CliffPolicy,
  PricingRuleScope,
} from '@domain/models';

export interface ExcelNoteSummary {
  category: string;
  title: string;
  amount: number | null;
  /** Mức tối thiểu file ghi kèm mức phí (thêm mới); không có thì null */
  min_amount?: number | null;
  unit: string;
  /** Loại tiền của mức phí (thêm mới; ghi chú không có mức tiền thì bỏ trống). */
  currency?: string;
  source_sheet: string | null;
  source_row: number | null;
  notes: string;
  is_ai_extracted: boolean;
}

/** Lý do khóa lúc lập báo giá; bản lưu cũ không có thì trả null, không suy đoán. */
/** Dòng VAT ngắn cho Sales: tỷ lệ đã cộng, đã gồm, hay chưa tính. null khi chưa rõ (giá đã bị khóa kèm lý do). */
export function vatNote(breakdown: Array<{ code: string; labelVi: string; status: string }>): string | null {
  const vat = breakdown.find((b) => b.code === 'TAX_VAT');
  if (!vat) return null;
  if (vat.status === 'INCLUDED') return 'VAT đã gồm trong giá file';
  if (vat.status === 'EXCLUDED') return 'Chưa gồm VAT';
  if (vat.status === 'CHARGED') {
    const pct = /VAT\s*([\d.,]+)\s*%/.exec(vat.labelVi)?.[1];
    return pct ? `Gồm VAT ${pct}%` : 'Gồm VAT';
  }
  return null;
}

/** Cột giá mà ZIP chuyển sang chỉ còn dòng bị đánh lỗi: chặn, không quay về cột của vùng khác */
/** Ngày gửi nằm trong hạn của bảng (không ghi ngày nào thì coi như không giới hạn phía đó) */
function inEffect(batch: { effectiveFrom?: string | null; effectiveTo?: string | null } | null | undefined, date: string): boolean {
  return (!batch?.effectiveFrom || batch.effectiveFrom <= date) && (!batch?.effectiveTo || batch.effectiveTo >= date);
}

function erroredColumn(destZone: string, sheetName?: string): string {
  return `Mã bưu chính này đi theo cột "${destZone}" trên sheet "${sheetName || ''}", nhưng giá cột đó đang bị đánh lỗi. Cần Ops kiểm lại bảng giá trước khi báo giá.`;
}

function storedUnquotableReason(requestPayload: string | null): string | null {
  return (JSON.parse(requestPayload || '{}') as { unquotableReason?: string }).unquotableReason ?? null;
}

/** Cảnh báo khi ZIP Bắc California được tính theo kênh Ngoài Cali */
const northCaliAssumption = (zip: string): QuoteAssumption => ({
  code: 'CA_ZIP_NORTH_OUTSIDE_CALI',
  messageVi: `ZIP ${zip.trim()} thuộc Bắc California (936–961); bảng giá chỉ nêu Cali vs Ngoài Cali → tạm áp kênh Ngoài Cali (giá có thể thấp hơn nếu nhà cung cấp tính toàn bang CA là Cali).`,
  priceImpact: 'RAISES',
  sourceRef: 'Sheet AIR US (C4/D4)',
});

/** Nhiều bảng đang dùng cùng một mã dịch vụ ("Giữ song song bảng giá cũ"): không tự chọn giá của bảng nào để gửi khách */
const parallelTablesAssumption = (tableCount: number, sheetName: string): QuoteAssumption => ({
  code: 'PARALLEL_PRICE_TABLES',
  messageVi: `Dịch vụ này đang có ${tableCount} bảng giá dùng song song (cùng sheet "${sheetName}"). Đang hiện giá của bảng nạp sau cùng; hãy ngừng bảng không dùng nữa hoặc hỏi lại nhà cung cấp trước khi gửi khách.`,
  priceImpact: 'UNKNOWN',
  sourceRef: `Sheet ${sheetName}`,
});

/** Mỗi mã dịch vụ lấy đúng một bảng: dòng đã xếp bảng nạp sau cùng lên đầu */
function newestTableOnly<T extends { batchId: string }>(rows: T[]): { rows: T[]; tableCount: number } {
  return { rows: rows.filter((r) => r.batchId === rows[0].batchId), tableCount: new Set(rows.map((r) => r.batchId)).size };
}

interface SnapshotRow {
  id: string;
  snapshotCode: string;
  partnerId: string;
  serviceCode: string;
  region: string;
  actualWeightKg: number;
  chargeableWeightKg: number;
  level1RawRate: number;
  level2Baseline: number | null;
  level3Final: number | null;
  isQuotable: number;
  p0HandoffId: string | null;
  requestPayload: string | null;
  breakdownJson: string | null;
  createdAt: string;
  customerId?: string | null;
  customerName?: string | null;
  createdBy?: string | null;
}

/** Tiêu đề bảng giá nằm ở các dòng đầu sheet */
const TITLE_ROWS = 15;

/** Dòng vùng xa đã tra trong một lượt so sánh, theo bảng + ZIP (F217) */
type RemoteZipMemo = Map<string, ReturnType<QuoteService['fetchRemoteZipRows']>>;

/** "2027-01-05" → "05/01/2027" (ngày lịch, không đổi múi giờ) */
const vnDateLabel = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

@Injectable()
export class QuoteService {
  private engine = new DomainPricingEngine();
  private readonly logger = new Logger(QuoteService.name);

  constructor(
    private prisma: PrismaService,
    private aiGateway: AiGatewayService,
  ) {}

  private ruleEffectivity(targetDate: string) {
    return {
      AND: [
        { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: targetDate } }] },
        { OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }] },
        { OR: [{ receiptId: null }, { receipt: { batches: { some: {
          batchStatus: 'ACTIVE',
          AND: [
            { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: targetDate } }] },
            { OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }] },
          ],
        } } } }] },
      ],
    };
  }

  private async applyActiveFuelRules(
    rates: CandidateItemModel[],
    targetDate: string,
  ): Promise<CandidateItemModel[]> {
    const activeFuelRules = await this.prisma.surchargeRule.findMany({
      where: {
        ruleCategory: 'FUEL_SURCHARGE',
        ruleStatus: 'ACTIVE',
        AND: [
          { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: targetDate } }] },
          { OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }] },
        ],
      },
    });
    if (activeFuelRules.length === 0) return rates;

    return rates.map((rate) => {
      if (rate.fuelStatus === 'INCLUDED') return rate;

      const matched = activeFuelRules.filter(
        (rule) =>
          rule.partnerId === rate.partnerId &&
          (!rule.serviceCode || rule.serviceCode === rate.serviceCode) &&
          (rule.targetRegion === 'ALL' || rule.targetRegion === rate.regionCode),
      );

      if (matched.length === 0) return rate;

      if (matched.length === 1) {
        return {
          ...rate,
          fuelStatus: 'EXCL',
          fuelRatePercent: matched[0].surchargeAmount,
        };
      }

      // Multiple rules matched: only combine if explicitly verified ADDITIVE; otherwise HOLD (UNKNOWN) per RV-06
      const allAdditive = matched.every((m) => m.combinationMode === 'ADDITIVE');
      if (allAdditive) {
        const totalPct = matched.reduce((sum, m) => sum + m.surchargeAmount, 0);
        return {
          ...rate,
          fuelStatus: 'EXCL',
          fuelRatePercent: totalPct,
        };
      }

      return {
        ...rate,
        fuelStatus: 'UNKNOWN',
        fuelRatePercent: undefined,
      };
    });
  }

  /** Chỉ quy tắc người đã duyệt mới được hiện thành tiền hoặc được áp miễn trừ. */
  private isReviewedRule(
    rule: { ruleStatus: string | null; verifiedBy?: string | null },
    isPreviewMode: boolean,
  ): boolean {
    if (rule.ruleStatus === 'ACTIVE') return true;
    return isPreviewMode && rule.ruleStatus === 'APPROVED' && Boolean(rule.verifiedBy);
  }

  private async loadCoverage(batchIds: string[]): Promise<Map<string, CoverageContext>> {
    const contexts = new Map<string, CoverageContext>();
    // Mỗi bảng đọc độc lập: chạy song song (nhiều nhà cung cấp thì đọc lần lượt mất vài giây mỗi lần báo giá)
    await Promise.all([...new Set(batchIds)].map(async (batchId) => {
      const batch = await this.prisma.candidateBatch.findUnique({
        where: { id: batchId },
        select: { receiptId: true, parserVersion: true },
      });
      if (!batch?.receiptId) return;
      const heldScope = { receiptId: batch.receiptId, ruleStatus: { in: ['HOLD', 'NEED_REVIEW'] } };
      const [heldRules, heldRemote, sheets, questions, limitRules] = await Promise.all([
        this.prisma.surchargeRule.findMany({
          where: { ...heldScope, ruleCategory: { not: 'REMOTE_ZIPCODE' } },
          select: { sourceSheetName: true, commodityNameVi: true, ruleCategory: true, surchargeAmount: true, tiersJson: true },
        }),
        // Mỗi mã ZIP là một dòng: đếm theo danh sách, không nạp hết vào mỗi lần báo giá
        this.prisma.surchargeRule.groupBy({
          by: ['sourceSheetName', 'targetRegion'],
          where: { ...heldScope, ruleCategory: 'REMOTE_ZIPCODE' },
          _count: { _all: true },
        }),
        this.prisma.candidateItem.findMany({ where: { batchId }, distinct: ['sourceSheetName'], select: { sourceSheetName: true } }),
        this.prisma.clarificationQuestion.findMany({
          where: {
            batchId,
            status: 'ANSWERED',
            OR: [
              { questionKey: { startsWith: 'VAL:DIM_DIVISOR_UNKNOWN:' } },
              { questionKey: { startsWith: AI_AUDIT_PREFIX } },
              { questionKey: { startsWith: 'UNREAD_' } },
            ],
          },
          select: { questionKey: true, questionVi: true, targetSheet: true, answerPayloadJson: true },
        }),
        this.prisma.surchargeRule.findMany({
          where: { receiptId: batch.receiptId, ruleCategory: { in: ['LIMIT', 'CONDITION_NOTE', 'UNSUPPORTED_RULE'] }, supersededById: null },
          select: { ruleCategory: true, sourceSheetName: true, notes: true, commodityNameVi: true, tiersJson: true, serviceCode: true, combinationMode: true },
        }),
      ]);
      const meta = decodeParserMeta(batch.parserVersion);
      const confirmed = new Set(
        questions
          .filter((q) => typeof safeJsonParse<{ dim_divisor?: number }>(q.answerPayloadJson, {}).dim_divisor === 'number')
          .map((q) => q.targetSheet),
      );
      // Ô chưa đọc người duyệt đã đối chiếu là không cần, hoặc đã thành giá trọn gói: không nhắc lại ở mỗi báo giá
      const settledUnread = new Set(
        questions
          .filter((q) => q.questionKey.startsWith('UNREAD_'))
          .filter((q) => ['ACK_UNREAD_OK', 'UNREAD_FLAT_BANDS'].includes(String(safeJsonParse<{ option_value?: string }>(q.answerPayloadJson, {}).option_value)))
          .map((q) => q.questionKey),
      );
      const unreadKey = (u: { kind?: string; sheetName: string }) => `${u.kind === 'TEXT' ? 'UNREAD_TEXT' : 'UNREAD_CELLS'}:${u.sheetName}`;
      const answerHolds = questions
        .filter((q) => q.questionKey.startsWith(AI_AUDIT_PREFIX) && holdsQuote(q.answerPayloadJson))
        .map((q) => ({ sheet: q.targetSheet, question: q.questionVi }));
      contexts.set(batchId, {
        answerHolds,
        heldRules,
        heldRemoteLists: heldRemote.map((g) => ({ sheet: g.sourceSheetName, region: g.targetRegion, count: g._count._all })),
        limitRules,
        ruleLockedSheets: await ruleLockedSheets(this.prisma, batchId),
        priceSheets: sheets.map((s) => s.sourceSheetName),
        unread: (meta.unreadCells ?? []).filter((u) => u.kind === 'READBACK' || !settledUnread.has(unreadKey(u))),
        dimUnknownSheets: (meta.validatorFindings ?? [])
          .filter((f) => f.code === 'DIM_DIVISOR_UNKNOWN' && !confirmed.has(f.sheetName))
          .map((f) => f.sheetName),
      });
    }));
    return contexts;
  }

  async simulateQuote(
    req: QuoteRequestModel & {
      markupPercent?: number;
      /** Người lập phiếu, ghi vào bản lưu */
      createdBy?: string;
      /** goods_key của loại hàng đã chọn ở So sánh giá: cùng mã mà khác tên thì không áp (N68) */
      commodityKey?: string;
      /** Khách nhận báo giá (đã kiểm quyền ở controller); null = khách lẻ */
      customer?: { id: string; name: string } | null;
      /** Phí nhập tay cho lô này (đã kiểm quyền ở controller) */
      manualFees?: ManualFeeInput[];
      /** Tên người nhập phí tay, in trong ghi chú của dòng phí */
      manualFeesBy?: string;
    },
  ) {
    const targetDate = req.shipDate?.trim() || vnToday();
    const markupPct = req.markupPercent && req.markupPercent > 0 ? req.markupPercent : 0;

    // 1. Chỉ lấy bảng ACTIVE. Bảng chưa duyệt chỉ được dùng khi người dùng chủ động chọn (batchId).
    const activeBatchFilter = {
      batchStatus: 'ACTIVE',
      AND: [
        { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: targetDate } }] },
        { OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }] },
      ],
    };

    const rawRates = await this.prisma.candidateItem.findMany({
      where: {
        serviceCode: req.serviceCode,
        ruleCheckStatus: { not: 'ERROR' },
        batch: req.batchId?.trim() ? { id: req.batchId.trim() } : activeBatchFilter,
      },
      include: {
        batch: {
          // parserVersion (ghi chú AI, có thể ~100 KB) không lấy theo từng dòng: đọc một lần ở dưới
          select: { p0HandoffId: true, versionNumber: true, receiptId: true, batchStatus: true, effectiveFrom: true, effectiveTo: true },
        },
      },
      orderBy: [{ batch: { versionNumber: 'desc' } }, { batch: { createdAt: 'desc' } }],
    });

    if (rawRates.length === 0) {
      // Đại lý có bảng mới đã duyệt nhưng chưa tới ngày hiệu lực: nói rõ thay vì chỉ báo "không có bảng" (F232)
      const owner = await this.prisma.candidateItem.findFirst({ where: { serviceCode: req.serviceCode }, select: { partnerId: true } });
      const waiting = owner
        ? (await this.scheduledTablesFor(targetDate, req.batchId?.trim(), { serviceCode: req.serviceCode })).find((t) => t.partner_id === owner.partnerId)
        : undefined;
      const later = waiting
        ? ` Bảng mới của đại lý này đã duyệt, hiệu lực từ ${vnDateLabel(waiting.effective_from)}, nhưng tới ngày đó mới được dùng để báo giá: đợi tới ngày hiệu lực rồi tính lại, hoặc chọn ngày gửi sớm hơn.`
        : '';
      throw new NotFoundException(
        `Không có bảng cước đang áp dụng ngày ${vnDateLabel(targetDate)} cho dịch vụ ${req.serviceCode}.${later} Muốn tính thử trên bảng chưa duyệt, hãy chọn đúng bảng đó.`,
      );
    }

    const firstBatchId = rawRates[0].batchId;
    const { rows: batchRowsOnly, tableCount: parallelTables } = newestTableOnly(rawRates);
    const p0HandoffId = batchRowsOnly[0].batch?.p0HandoffId || null;
    // Chọn đích danh một bảng đang dùng nhưng ngày gửi nằm ngoài hạn của bảng: chỉ tính thử (NHAP-), không ra phiếu chính thức
    const isOpsConfirmedBatch = batchRowsOnly[0].batch?.batchStatus === 'ACTIVE' && inEffect(batchRowsOnly[0].batch, targetDate);
    const isPreviewMode = !isOpsConfirmedBatch;
    const targetReceiptId = batchRowsOnly[0].batch?.receiptId || undefined;
    let rates: CandidateItemModel[] = batchRowsOnly.map((r) => this.mapRawCandidateItem(r));

    const targetPartnerId = rates[0].partnerId;
    let targetSheetName = rates[0].provenance.sheetName || '';

    // 2. P0 Destination routing & gating (AIR US ZIP/CA routing, AIR ÚC TOLL/AUPOST ZIP_ZONE_MAP, UPS Country/OFF gates)
    const destCtx = await this.resolveP0DestinationContext({
      req,
      rates,
      batchId: firstBatchId,
      receiptId: targetReceiptId,
    });
    const effectiveReq: QuoteRequestModel = { ...req, serviceCode: destCtx.effectiveServiceCode, commodityLabel: await this.commodityLabel(req.commodityCode, req.commodityKey) };
    const commodityOwners = await this.commodityOwners(req.commodityCode, req.commodityKey);
    if (destCtx.switchedRates && destCtx.switchedRates.length > 0) {
      rates = destCtx.switchedRates;
      targetSheetName = rates[0].provenance.sheetName || targetSheetName;
    }

    // 3. Fetch commodities, mandatory fees, exemptions, conditional mayIncur, blocking HOLD/NEED_REVIEW rules
    const allPartnerRules = await this.prisma.surchargeRule.findMany({
      where: {
        partnerId: targetPartnerId,
        ruleCategory: {
          in: ['COMMODITY', 'MANDATORY_FEE', 'IMPORT_SURCHARGE', 'CONDITION_NOTE', 'UNSUPPORTED_RULE', 'EXEMPTION', 'LIMIT'],
        },
        ...(targetReceiptId && isPreviewMode
          ? {
              receiptId: targetReceiptId,
              ruleStatus: { in: ['ACTIVE', 'APPROVED', 'PENDING_REVIEW', 'HOLD', 'NEED_REVIEW'] },
            }
          : {
              ruleStatus: { in: ['ACTIVE', 'HOLD', 'NEED_REVIEW', 'PENDING_REVIEW', 'APPROVED'] },
              ...this.ruleEffectivity(targetDate),
            }),
      },
      orderBy: [{ sourceRowIndex: 'asc' }, { commodityCode: 'asc' }],
    });

    const activeComms = allPartnerRules.filter(
      (c) =>
        (isPreviewMode
          ? ['ACTIVE', 'APPROVED', 'PENDING_REVIEW', 'HOLD'].includes(c.ruleStatus || '')
          : c.ruleStatus === 'ACTIVE') &&
        (c.ruleCategory === 'COMMODITY' || c.ruleCategory === 'IMPORT_SURCHARGE') &&
        (!req.commodityKey || c.commodityCode !== req.commodityCode || goodsKey(c.commodityCode, c.commodityNameVi) === req.commodityKey),
    );
    const commodities: SurchargeCommodityModel[] = activeComms.map((c) => ({
      partnerId: c.partnerId,
      receiptId: c.receiptId,
      serviceCode: c.serviceCode,
      targetRegion: c.targetRegion,
      commodityCode: c.commodityCode || '',
      commodityNameVi: c.commodityNameVi || '',
      surchargeAmount: c.surchargeAmount,
      surchargeUnit: (c.surchargeUnit as SurchargeCommodityModel['surchargeUnit']) || 'PER_KG',
      currency: c.currency || 'VND',
      minSurchargeAmount: c.minSurchargeAmount ?? null,
      tiersJson: c.tiersJson ?? null,
      sourceSheetName: c.sourceSheetName || undefined,
      notes: c.notes || undefined,
    }));

    const mandatoryFees: MandatoryFeeModel[] = allPartnerRules
      .filter((r) => r.ruleCategory === 'MANDATORY_FEE' && r.ruleStatus === 'ACTIVE')
      .map((f) => ({
        partnerId: f.partnerId,
        receiptId: f.receiptId,
        serviceCode: f.serviceCode,
        ruleCategory: f.ruleCategory,
        ruleStatus: f.ruleStatus,
        combinationMode: f.combinationMode,
        commodityCode: f.commodityCode || 'FEE',
        commodityNameVi: f.commodityNameVi || f.commodityCode || 'Phụ phí bắt buộc',
        targetRegion: f.targetRegion,
        surchargeAmount: f.surchargeAmount,
        surchargeUnit: (f.surchargeUnit as MandatoryFeeModel['surchargeUnit']) || 'PER_KG',
        minSurchargeAmount: f.minSurchargeAmount ?? null,
        currency: f.currency || 'VND',
        sourceSheetName: f.sourceSheetName || undefined,
        sourceRowIndex: f.sourceRowIndex || undefined,
        notes: f.notes || undefined,
      }));

    // Collect Exemption flags (e.g. UPS B48: AHC, VSVX, RESIDENTIAL)
    const exemptFlags: string[] = [];
    for (const r of allPartnerRules) {
      if (r.ruleCategory !== 'EXEMPTION' || !this.isReviewedRule(r, isPreviewMode)) continue;
      // Miễn phí của file khác (bản cũ giữ song song, bản nháp) không áp cho giá của file này
      if (r.receiptId && targetReceiptId && r.receiptId !== targetReceiptId) continue;
      if (r.sourceSheetName && targetSheetName && r.sourceSheetName.toLowerCase() !== targetSheetName.toLowerCase()) continue;
      if (r.tiersJson) {
        try {
          const parsedEx = JSON.parse(r.tiersJson) as { exemptFlags?: string[] };
          if (Array.isArray(parsedEx.exemptFlags)) {
            for (const f of parsedEx.exemptFlags) {
              if (!exemptFlags.includes(f)) exemptFlags.push(f);
            }
          }
        } catch {
          // Ignore malformed JSON
        }
      }
    }

    // Collect Conditional Fees ("Có thể phát sinh" — Principle 5: NEVER added into L3 all-in)
    const conditionalMayIncur: MayIncurFee[] = [];
    // Khoản chưa duyệt của bảng khác (bản cũ, bản nháp) không được lẫn vào ghi chú của bảng này
    const ofThisSource = allPartnerRules.filter(
      (r) =>
        (r.ruleStatus === 'ACTIVE' || !r.receiptId || r.receiptId === targetReceiptId) &&
        // Quy tắc gắn một dịch vụ (vd. cột đi xe tải) không thuộc báo giá của cột khác cùng sheet
        (!r.serviceCode || r.serviceCode === rates[0].serviceCode),
    );
    for (const r of ofThisSource) {
      if (!['CONDITION_NOTE', 'UNSUPPORTED_RULE', 'LIMIT'].includes(r.ruleCategory)) continue;
      if (r.sourceSheetName && targetSheetName && r.sourceSheetName.toLowerCase() !== targetSheetName.toLowerCase()) continue;
      if (r.surchargeAmount <= 0 && r.ruleCategory === 'LIMIT') continue;
      const reviewed = this.isReviewedRule(r, isPreviewMode);
      const baseName = r.commodityNameVi || r.commodityCode || 'Phụ phí có điều kiện';
      conditionalMayIncur.push({
        code: r.commodityCode || `COND_${r.sourceRowIndex || 0}`,
        nameVi: reviewed ? baseName : `${baseName} (chưa duyệt)`,
        amount: reviewed && r.surchargeAmount > 0 ? r.surchargeAmount : null,
        currency: r.currency || 'VND',
        unit: r.surchargeUnit || 'NOTE_ONLY',
        sourceRef: r.sourceSheetName ? `Sheet ${r.sourceSheetName}${r.sourceRowIndex ? ` (R${r.sourceRowIndex})` : ''}` : 'Ghi chú đối tác',
        notes: r.notes || undefined,
      });
    }
    // Phí đọc từ ảnh (mã IMG_…) là loại hàng để chọn, nhưng máy không biết phí đó áp cho mọi lô hay chỉ một loại hàng
    // (VD "Phí an ninh: 2.000đ/kg"). Lô không chọn đúng loại đó thì vẫn nhắc "có thể phát sinh", không cộng vào giá.
    for (const r of ofThisSource) {
      if (r.ruleCategory !== 'COMMODITY' || !r.commodityCode?.startsWith('IMG_') || r.commodityCode === req.commodityCode) continue;
      // Phí ảnh của file khác cùng đại lý (ảnh khác cùng tên "Ảnh · trang 1", bản cũ) không thuộc bảng này: máy tính giá cũng bỏ qua nó
      if (r.receiptId && targetReceiptId && r.receiptId !== targetReceiptId) continue;
      if (r.sourceSheetName && targetSheetName && r.sourceSheetName.toLowerCase() !== targetSheetName.toLowerCase()) continue;
      const reviewed = this.isReviewedRule(r, isPreviewMode);
      const baseName = r.commodityNameVi || r.commodityCode;
      conditionalMayIncur.push({
        code: r.commodityCode,
        nameVi: reviewed ? baseName : `${baseName} (chưa duyệt)`,
        amount: reviewed && r.surchargeAmount > 0 ? r.surchargeAmount : null,
        currency: r.currency || 'VND',
        unit: r.surchargeUnit || 'NOTE_ONLY',
        sourceRef: r.sourceSheetName ? `Sheet ${r.sourceSheetName}${r.sourceRowIndex ? ` (R${r.sourceRowIndex})` : ''}` : 'Ghi chú đối tác',
        notes: `Chỉ cộng vào giá khi chọn khoản này ở "Loại hàng & phụ thu". ${r.notes || ''}`.trim(),
      });
    }

    const blockingSheetRules: NonNullable<CalculateQuoteOptions['blockingSheetRules']> = allPartnerRules
      .filter(
        (r) =>
          (r.ruleCategory === 'MANDATORY_FEE' && r.ruleStatus !== 'ACTIVE' && !isPreviewMode) ||
          (r.ruleCategory === 'UNSUPPORTED_RULE' &&
            (r.ruleStatus === 'NEED_REVIEW' || r.ruleStatus === 'HOLD') &&
            r.chargeScope === 'MANDATORY_BASELINE'),
      )
      .map((r) => ({
        partnerId: r.partnerId,
        receiptId: r.receiptId,
        serviceCode: r.serviceCode,
        targetRegion: r.targetRegion,
        ruleCategory: r.ruleCategory,
        ruleStatus: r.ruleStatus,
        commodityNameVi: r.commodityNameVi || r.commodityCode || 'Quy tắc chưa hỗ trợ',
        sourceSheetName: r.sourceSheetName || undefined,
        notes: r.notes || undefined,
      }));

    const excelNotes: ExcelNoteSummary[] = ofThisSource
      .filter(
        (r) =>
          !r.sourceSheetName ||
          !targetSheetName ||
          r.sourceSheetName.toLowerCase() === targetSheetName.toLowerCase(),
      )
      .map((r) => ({
        category: r.ruleCategory,
        title: r.commodityNameVi || r.commodityCode || 'Lưu ý',
        amount: this.isReviewedRule(r, isPreviewMode) && r.surchargeAmount > 0 ? r.surchargeAmount : null,
        min_amount: this.isReviewedRule(r, isPreviewMode) && (r.minSurchargeAmount ?? 0) > 0 ? r.minSurchargeAmount : null,
        unit: r.surchargeUnit,
        currency: r.currency || 'VND',
        source_sheet: r.sourceSheetName,
        source_row: r.sourceRowIndex,
        notes: r.notes || '',
        is_ai_extracted: (r.notes || '').startsWith('[AI'),
      }));

    const batchParserRaw = (
      await this.prisma.candidateBatch.findUnique({ where: { id: firstBatchId }, select: { parserVersion: true } })
    )?.parserVersion;
    if (batchParserRaw?.startsWith('{')) {
      try {
        const meta = JSON.parse(batchParserRaw) as {
          aiInsights?: Array<{ sheet_name: string; dim_divisor_hint?: string | null; ai_notes?: string }>;
          fixedFxHints?: Array<{ sheetName: string; cellAddress: string; rateValue: number; inferredCurrency: string | null; rawText: string }>;
        };
        const sheetInsight = (meta.aiInsights || []).find(
          (ins) => ins.sheet_name.trim().toLowerCase() === targetSheetName.trim().toLowerCase(),
        );
        if (sheetInsight?.ai_notes) {
          excelNotes.unshift({
            category: 'AI_SHEET_NOTE',
            title: `AI đọc Sheet ${sheetInsight.sheet_name}${sheetInsight.dim_divisor_hint ? ` (DIM ${sheetInsight.dim_divisor_hint})` : ''}`,
            amount: null,
            unit: 'NOTE_ONLY',
            source_sheet: sheetInsight.sheet_name,
            source_row: null,
            notes: `[AI Rà Sheet] ${sheetInsight.ai_notes}`,
            is_ai_extracted: true,
          });
        }
        for (const fx of meta.fixedFxHints || []) {
          if (fx.sheetName.trim().toLowerCase() === targetSheetName.trim().toLowerCase() && !fx.inferredCurrency) {
            destCtx.assumptions.push({
              code: 'AMBIGUOUS_FIXED_FX_RATE',
              messageVi: `Sheet ${fx.sheetName} (${fx.cellAddress}) ghi "${fx.rawText}" không rõ đồng ngoại tệ; phí ngoại tệ giữ nguyên ở mục "Có thể phát sinh".`,
              priceImpact: 'NEUTRAL',
              sourceRef: `Ô ${fx.cellAddress} · Sheet ${fx.sheetName}`,
            });
          }
        }
      } catch {
        // Ignore malformed metadata JSON
      }
    }

    // 4. Remote Zipcodes Map scoped strictly to partner catalog
    const { partnersWithCatalog, remoteZipcodes, heldRemoteZones } = await this.loadRemoteZipContext(
      req.destinationZip,
      [targetPartnerId],
      resolvePostalRegion(req.countryHint, rates[0].regionCode),
      targetDate,
      rates[0],
      isPreviewMode,
      targetReceiptId,
    );

    // 5. Resolve active FuelSurchargeRules, FX rates & calculate deterministic quote
    const [resolvedRates, globalFxRates] = await Promise.all([
      this.applyActiveFuelRules(rates, targetDate),
      this.loadActiveFxRatesMap(),
    ]);
    const sheetFx = applySheetFixedFx(globalFxRates, batchParserRaw, targetSheetName);
    const fxRates = sheetFx.rates;
    destCtx.assumptions.push(...sheetFx.assumptions);
    const coverageContext = (await this.loadCoverage([firstBatchId])).get(firstBatchId);
    const coverage = coverageContext ? quoteCoverage(coverageContext, targetSheetName, effectiveReq, rates[0].dimDivisor, rates[0].regionCode, req.countryHint, rates[0].serviceCode) : null;
    destCtx.assumptions.push(...(coverage?.assumptions ?? []));
    const byPostcode = await this.postcodeZone(rates[0], req.destinationZip);
    const zipBlock = (await this.zipBlockReason(firstBatchId, rates[0], req.destinationZip)) || byPostcode.block;
    if (byPostcode.note) destCtx.assumptions.push({ code: 'POSTCODE_ZONE', messageVi: byPostcode.note, priceImpact: 'NEUTRAL' });
    if (parallelTables > 1) destCtx.assumptions.push(parallelTablesAssumption(parallelTables, targetSheetName));
    const result = this.engine.calculateQuote(effectiveReq, resolvedRates, commodities, remoteZipcodes, mandatoryFees, {
      partnerHasRemoteCatalog: partnersWithCatalog.has(targetPartnerId),
      heldRemoteZones: heldRemoteZones.get(targetPartnerId),
      fxRates,
      exemptFlags,
      conditionalMayIncur,
      isOpsConfirmedBatch,
      preflightAssumptions: destCtx.assumptions,
      preflightBlockReason: isLocalDelivery(rates[0].destZone)
        ? 'Đây là phí giao nội địa ở nước đến (phụ phí), không phải cước vận chuyển nên không báo giá riêng được.'
        : destCtx.blockReason || zipBlock || coverage?.blockReason || undefined,
      skipRemoteZipCheck: destCtx.skipRemoteZipCheck,
      blockingSheetRules,
      commodityOwners,
    });
    // Phí nhập tay: cộng sau khi tính từ file; không gỡ cờ chặn nào. Lệch tiền (báo giá ngoại tệ) thì khóa.
    const manual = applyManualFees({
      fees: req.manualFees ?? [],
      chargeableWeightKg: result.chargeableWeightKg,
      currency: result.currency,
      isQuotable: result.isQuotable,
      costFinal: result.level3FinalAllin ?? null,
      markupPercent: markupPct,
      vatMode: quoteVatMode(result.breakdown),
      vatPercent: result.appliedVatPercent,
      enteredBy: req.manualFeesBy,
    });
    if (manual.breakdown.length > 0) {
      result.breakdown.push(...manual.breakdown);
      result.assumptions.push(...manual.assumptions);
      if (manual.blockReason) {
        result.isQuotable = false;
        result.quoteStatus = 'BLOCKED';
        result.unquotableReason = result.unquotableReason || manual.blockReason;
      }
      result.level3FinalAllin = manual.costFinal ?? undefined;
      if (result.isQuotable && result.quoteStatus === 'QUOTABLE' && manual.assumptions.length > 0) result.quoteStatus = 'QUOTABLE_WITH_ASSUMPTIONS';
    }
    const sellPrice = result.isQuotable ? manual.sellPrice : null;

    // 6. Persist immutable QuoteSnapshot
    const now = new Date();
    // Phiếu gửi khách cần nơi nhận hàng và hạn hiệu lực chốt ngay lúc lập phiếu
    const sourceBatch = await this.prisma.candidateBatch.findUnique({
      where: { id: firstBatchId },
      select: { effectiveTo: true, receipt: { select: { sourceFilename: true, partnerName: true } } },
    });
    // Tên đại lý cho người đọc, giống màn So sánh giá
    const partnerDisplayName =
      PARTNER_CATALOG[result.partnerId] || sourceBatch?.receipt?.partnerName?.trim() || result.partnerName;
    const originCode =
      originOf(`${sourceBatch?.receipt?.sourceFilename ?? ''} ${rates[0].serviceName ?? ''} ${targetSheetName ?? ''}`) ??
      (await this.titleOrigins([{ receiptId: rates[0].receiptId, sheetName: targetSheetName }])).get(`${rates[0].receiptId}|${targetSheetName}`) ??
      null;
    // Mã bắt đầu bằng NHAP- để dấu nháp đi theo bản lưu, danh sách và bản in
    // Số trong mã theo giờ Việt Nam để khớp ngày lập in trên phiếu
        const snapshotCode = `${isPreviewMode ? 'NHAP-' : ''}QT-${vnStamp(now)}-${uuidv4().slice(0, 6).toUpperCase()}`;
    await this.prisma.quoteSnapshot.create({
      data: {
        id: uuidv4(),
        snapshotCode,
        partnerId: result.partnerId,
        serviceCode: result.serviceCode,
        region: result.region,
        actualWeightKg: result.weightKg,
        chargeableWeightKg: result.chargeableWeightKg,
        level1RawRate: result.level1RawRate,
        level2Baseline: result.level2BaselineAllin ?? null,
        level3Final: sellPrice ?? (result.level3FinalAllin ?? null),
        isQuotable: result.isQuotable ? 1 : 0,
        p0HandoffId,
        requestPayload: JSON.stringify({
          ...effectiveReq,
          quoteCurrency: result.currency,
          unquotableReason: result.isQuotable ? undefined : result.unquotableReason,
          assumptionCodes: result.assumptions.map((a) => a.code),
          originLabel: originCode ? ORIGIN_LABEL[originCode] : null,
          quoteValidUntil: quoteValidUntil(vnToday(now), sourceBatch?.effectiveTo ?? null, vatNote(result.breakdown)),
        }),
        breakdownJson: JSON.stringify(result.breakdown),
        createdAt: now.toISOString().replace('T', ' ').slice(0, 19),
        customerId: req.customer?.id ?? null,
        customerName: req.customer?.name ?? null,
        createdBy: req.createdBy ?? null,
      },
    });

    return {
      snapshot_code: snapshotCode,
      p0_handoff_id: p0HandoffId,
      is_preview_unconfirmed: isPreviewMode,
      partner_id: result.partnerId,
      partner_name: partnerDisplayName,
      service_code: result.serviceCode,
      service_name: result.serviceName,
      region: result.region,
      currency: result.currency,
      weight_kg: result.weightKg,
      dim_weight_kg: result.dimWeightKg,
      chargeable_weight_kg: result.chargeableWeightKg,
      level1_raw_rate: result.level1RawRate,
      level2_baseline_allin: result.level2BaselineAllin,
      level3_final_allin: result.level3FinalAllin,
      markup_percent: markupPct,
      sell_price: sellPrice,
      ...(manual.breakdown.length > 0
        ? {
            manual_fee_totals: {
              amount: manual.totals.amount,
              vat: manual.totals.vat,
              pass_through: manual.totals.passThrough,
              pass_through_vat: manual.totals.passThroughVat,
            },
          }
        : {}),
      fuel_status: result.fuelStatus,
      quote_status: result.quoteStatus,
      confidence: result.confidence,
      is_quotable: result.isQuotable,
      unquotable_reason: result.unquotableReason,
      assumptions: result.assumptions.map((a) => ({
        code: a.code,
        message_vi: a.messageVi,
        price_impact: a.priceImpact,
        source_ref: a.sourceRef || null,
      })),
      may_incur: result.mayIncur.map((m) => ({
        code: m.code,
        name_vi: m.nameVi,
        amount: m.amount,
        currency: m.currency,
        unit: m.unit,
        source_ref: m.sourceRef,
        notes: m.notes || null,
      })),
      breakdown: result.breakdown.map((b) => ({
        code: b.code,
        label_vi: b.labelVi,
        amount: b.amount,
        status: b.status,
        confidence: b.confidence || result.confidence,
        source_ref: b.sourceRef || null,
        notes: b.notes,
      })),
      provenance: {
        type: result.provenance.type,
        sheet_name: result.provenance.sheetName,
        cell_address: result.provenance.cellAddress,
        row_index: result.provenance.rowIndex,
        col_index: result.provenance.colIndex,
        raw_value: result.provenance.rawValue,
        footnote: result.provenance.footnote,
      },
      excel_notes: excelNotes,
    };
  }

  private async resolveP0DestinationContext(input: {
    req: QuoteRequestModel;
    rates: CandidateItemModel[];
    batchId: string;
    receiptId?: string;
  }): Promise<{
    effectiveServiceCode: string;
    switchedRates?: CandidateItemModel[];
    assumptions: QuoteAssumption[];
    blockReason?: string;
    skipRemoteZipCheck?: boolean;
  }> {
    const { req, rates, batchId, receiptId } = input;
    const assumptions: QuoteAssumption[] = [];
    let effectiveServiceCode = req.serviceCode;
    let switchedRates: CandidateItemModel[] | undefined;
    let blockReason: string | undefined;
    let skipRemoteZipCheck = false;

    const first = rates[0];
    const sheetUpper = (first.provenance.sheetName || '').toUpperCase().trim();
    const destUpper = (first.destZone || '').toUpperCase();

    // A. AIR US mandatory ZIP gate + California ZIP router (900-935 Cali vs 936-961 North CA assumption vs 962+ Outside Cali + Remote USA)
    if (sheetUpper === 'AIR US') {
      const zipRaw = (req.destinationZip || '').trim();
      if (!zipRaw) {
        blockReason =
          'Chuyên tuyến AIR US (Cali / Ngoài Cali + Remote USA) bắt buộc nhập ZIP code đích để định tuyến đúng kênh và kiểm tra VSVX.';
      } else {
        const digits = zipRaw.replace(/\D/g, '');
        const zip5 = digits.slice(0, 5).padStart(5, '0');
        const zipInt = parseInt(zip5, 10);
        const isUstChannel = /\bUST\b/i.test(destUpper) || /_C$|_D$/i.test(req.serviceCode);

        if (isUstChannel && Number.isFinite(zipInt)) {
          let desiredZoneMatcher: 'CALI' | 'OUTSIDE_CALI' = 'OUTSIDE_CALI';
          if (zipInt >= 90000 && zipInt <= 93599) {
            desiredZoneMatcher = 'CALI';
          } else if (zipInt >= 93600 && zipInt <= 96199) {
            desiredZoneMatcher = 'OUTSIDE_CALI';
            assumptions.push(northCaliAssumption(zip5));
          } else {
            desiredZoneMatcher = 'OUTSIDE_CALI';
          }

          const allAirUsItems = await this.prisma.candidateItem.findMany({
            where: { batchId, sourceSheetName: first.provenance.sheetName },
            include: { batch: { select: { receiptId: true } } },
          });
          const isTarget = (it: (typeof allAirUsItems)[number]) => {
            const dz = it.destZone.toUpperCase();
            if (!/\bUST\b/i.test(dz)) return false;
            return desiredZoneMatcher === 'CALI'
              ? /\bCALI\b/i.test(dz) && !/NGOÀI\s*CALI/i.test(dz)
              : /NGOÀI\s*CALI/i.test(dz);
          };
          // Như báo giá thường: dòng bị đánh lỗi (ERROR) không được dùng để tính giá. Tìm cột đích trong các dòng
          // dùng được; chỉ khi mọi cột hợp ZIP đều bị đánh lỗi mới chặn, không quay về cột vùng khác (F296)
          const targetRow = allAirUsItems.find((it) => it.ruleCheckStatus !== 'ERROR' && isTarget(it));
          if (targetRow && targetRow.serviceCode !== effectiveServiceCode) {
            effectiveServiceCode = targetRow.serviceCode;
            switchedRates = allAirUsItems
              .filter((it) => it.serviceCode === targetRow.serviceCode && it.ruleCheckStatus !== 'ERROR')
              .map((it) => this.mapRawCandidateItem(it));
          } else if (!targetRow) {
            const errored = allAirUsItems.find(isTarget);
            if (errored && errored.serviceCode !== effectiveServiceCode) blockReason = erroredColumn(errored.destZone, first.provenance.sheetName);
          }
        }
      }
    }

    // B. AIR ÚC Postcode -> TOLL / AUPOST ZIP_ZONE_MAP auto-routing
    if (sheetUpper === 'AIR ÚC' && req.destinationZip?.trim() && receiptId) {
      const zip4 = req.destinationZip.trim().replace(/\D/g, '').padStart(4, '0');
      const firstColIdx = first.provenance.colIndex ?? 0;
      const isOversize = /OVERSIZE|169000/i.test(destUpper) || firstColIdx >= 14;
      if (!isOversize && zip4.length >= 4) {
        const isAuspost = /AUSPOST|AUPOST/i.test(destUpper) || firstColIdx >= 9;
        const mapSheetSub = isAuspost ? 'AUPOST' : 'TOLL';
        const zipMatch = await this.prisma.surchargeRule.findFirst({
          where: {
            receiptId,
            ruleCategory: { in: ['ZIP_ZONE_MAP', 'REMOTE_ZIPCODE'] },
            targetRegion: 'AU',
            zipcodePattern: zip4,
            sourceSheetName: { contains: mapSheetSub },
          },
        });
        if (zipMatch) {
          const zt = (zipMatch.zoneType || '').toUpperCase();
          if (zt === 'REMOTE_CHECK_CASE') {
            blockReason = `Postcode ${zip4} trên kênh ${mapSheetSub} thuộc danh mục REMOTE CHECK CASE (${zipMatch.sourceSheetName}) — cần Ops kiểm tra giá trực tiếp với hãng.`;
          } else {
            const targetZoneLabel = zt === 'METRO' ? 'METRO' : zt.replace('_', ' ');
            const allAirUc = await this.prisma.candidateItem.findMany({
              where: { batchId, sourceSheetName: first.provenance.sheetName },
              include: { batch: { select: { receiptId: true } } },
            });
            const isTarget = (it: (typeof allAirUc)[number]) => {
              const samePartner = isAuspost ? it.sourceColIndex >= 9 && it.sourceColIndex <= 13 : it.sourceColIndex <= 7;
              return samePartner && it.destZone.toUpperCase().includes(targetZoneLabel);
            };
            // Bỏ dòng bị đánh lỗi như ở AIR US (F296)
            const targetCol = allAirUc.find((it) => it.ruleCheckStatus !== 'ERROR' && isTarget(it));
            if (targetCol) {
              effectiveServiceCode = targetCol.serviceCode;
              switchedRates = allAirUc
                .filter((it) => it.serviceCode === targetCol.serviceCode && it.ruleCheckStatus !== 'ERROR')
                .map((it) => this.mapRawCandidateItem(it));
              skipRemoteZipCheck = true;
            } else {
              const errored = allAirUc.find(isTarget);
              if (errored) blockReason = erroredColumn(errored.destZone, first.provenance.sheetName);
            }
          }
        } else {
          blockReason = `Postcode "${zip4}" chưa có trong danh mục ${mapSheetSub} của nhà cung cấp (cần kiểm tra ngoại tuyến / Check Case với hãng).`;
        }
      }
    }

    // C. UPS Country Coverage Gate ("-" unserviced vs unrated Zone 3A)
    if (sheetUpper === 'UPS' && req.countryHint?.trim() && receiptId) {
      const cClean = req.countryHint.trim();
      const matchedCz = await this.prisma.countryZoneMapping.findFirst({
        where: {
          receiptId,
          sourceSheetName: 'UPS',
          OR: [
            { countryName: { contains: cClean } },
            { countryCode: { equals: cClean.toUpperCase() } },
          ],
        },
        orderBy: { sourceRowIndex: 'asc' },
      });
      if (matchedCz) {
        if (matchedCz.zoneCode === 'NOT_SERVICED') {
          blockReason = `Hãng UPS không phục vụ quốc gia "${matchedCz.countryName}" (ký hiệu "-" trên sheet UPS).`;
        } else {
          const zToken = matchedCz.zoneCode.toUpperCase();
          const hasMatchingCol =
            destUpper.includes(zToken) ||
            (/\bUSA\b|UNITED STATES/i.test(cClean) && destUpper.includes('USA')) ||
            (/CANADA/i.test(cClean) && destUpper.includes('CANADA'));
          if (!hasMatchingCol) {
            blockReason = `Quốc gia "${matchedCz.countryName}" thuộc ${matchedCz.zoneCode} trên bảng UPS, nhưng sheet UPS hiện chưa công bố cột giá cho ${matchedCz.zoneCode} (chỉ có USA, Zone 5, 6, 7).`;
          }
        }
      }
    }

    return { effectiveServiceCode, switchedRates, assumptions, blockReason, skipRemoteZipCheck };
  }

  /**
   * Bảng đã duyệt nhưng "Chờ hiệu lực" phủ ngày gửi đang hỏi (F232). Bảng này chưa được dùng để báo giá trước
   * (giá chỉ lấy từ bảng đang dùng), nên phải nói ra để đại lý không lặng lẽ biến mất khỏi danh sách.
   * `itemWhere`: chỉ nêu bảng có dòng giá khớp câu đang hỏi (dịch vụ, tuyến, hãng), không nêu bảng của tuyến khác (F267).
   */
  private async scheduledTablesFor(
    targetDate: string,
    previewBatchId?: string | null,
    itemWhere?: Prisma.CandidateItemWhereInput,
  ): Promise<Array<{ partner_id: string; partner_name: string; effective_from: string }>> {
    if (previewBatchId || targetDate <= vnToday()) return [];
    const rows = await this.prisma.candidateBatch.findMany({
      where: {
        batchStatus: 'SCHEDULED',
        effectiveFrom: { not: null, lte: targetDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }],
        ...(itemWhere ? { items: { some: itemWhere } } : {}),
      },
      select: { effectiveFrom: true, receipt: { select: { partnerId: true, partnerName: true } } },
      orderBy: { effectiveFrom: 'asc' },
      take: 20,
    });
    // Một đại lý có nhiều bảng chờ cùng ngày (mỗi file một bảng) chỉ nêu một lần
    const seen = new Set<string>();
    return rows
      .map((r) => ({
        partner_id: r.receipt.partnerId,
        partner_name: PARTNER_CATALOG[r.receipt.partnerId] || r.receipt.partnerName?.trim() || r.receipt.partnerId,
        effective_from: r.effectiveFrom ?? targetDate,
      }))
      .filter((t) => {
        const key = `${t.partner_id}|${t.effective_from}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  /**
   * Gắn thông tin bảng (mã phiếu nhận, hạn, tên file, tên đại lý) vào từng dòng giá bằng một lần tra theo mã bảng.
   * Thay cho `include` trên hàng chục nghìn dòng: cùng dữ liệu, nhưng không dựng lại một object lồng cho từng dòng (F233).
   */
  private async withBatchInfo<T extends { batchId: string }>(rows: T[]) {
    const ids = [...new Set(rows.map((r) => r.batchId))];
    const batches = ids.length
      ? await this.prisma.candidateBatch.findMany({
          where: { id: { in: ids } },
          select: { id: true, receiptId: true, effectiveTo: true, receipt: { select: { sourceFilename: true, partnerName: true } } },
        })
      : [];
    const byId = new Map(batches.map(({ id, ...info }) => [id, info]));
    return rows.map((r) => Object.assign(r, { batch: byId.get(r.batchId) }));
  }

  private mapRawCandidateItem(r: {
    id: string;
    batchId: string;
    rowSequence: number;
    partnerId: string;
    carrierCode: string | null;
    serviceCode: string;
    serviceName: string;
    serviceType: string;
    regionCode: string;
    destZone: string;
    weightFrom: number;
    weightTo: number;
    weightStep: number | null;
    minBillableWeight?: number | null;
    rateUnit: string | null;
    currency: string | null;
    baseRate: number;
    fuelStatus: string;
    fuelRatePercent: number | null;
    vatStatus: string | null;
    vatRatePercent: number | null;
    dimDivisor: number | null;
    baselineAllinRate: number | null;
    provenanceType: string | null;
    sourceSheetName: string;
    sourceCellAddress: string;
    sourceRowIndex: number;
    sourceColIndex: number;
    rawTextValue: string | null;
    footnoteText: string | null;
    ruleCheckStatus: string | null;
    ruleViolationReasons: string | null;
    batch?: { receiptId: string };
  }): CandidateItemModel {
    return {
      id: r.id,
      batchId: r.batchId,
      receiptId: r.batch?.receiptId,
      rowSequence: r.rowSequence,
      partnerId: r.partnerId,
      carrierCode: r.carrierCode || undefined,
      serviceCode: r.serviceCode,
      serviceName: r.serviceName,
      serviceType: r.serviceType,
      regionCode: r.regionCode,
      destZone: r.destZone,
      weightFrom: r.weightFrom,
      weightTo: r.weightTo,
      weightStep: r.weightStep || 0.5,
      minBillableWeight: r.minBillableWeight ?? null,
      rateUnit: r.rateUnit || 'PER_SHIPMENT',
      currency: r.currency || 'VND',
      baseRate: r.baseRate,
      fuelStatus: r.fuelStatus as CandidateItemModel['fuelStatus'],
      fuelRatePercent: r.fuelRatePercent ?? undefined,
      vatStatus: r.vatStatus || 'UNKNOWN',
      vatRatePercent: r.vatRatePercent ?? null,
      dimDivisor: r.dimDivisor || 5000,
      baselineAllinRate: r.baselineAllinRate || undefined,
      provenance: {
        type: (r.provenanceType as CandidateItemModel['provenance']['type']) || 'EXCEL_CELL',
        fileName: 'source_pricing.xlsx',
        sheetName: r.sourceSheetName,
        cellAddress: r.sourceCellAddress,
        rowIndex: r.sourceRowIndex,
        colIndex: r.sourceColIndex,
        rawValue: r.rawTextValue || undefined,
        footnote: r.footnoteText || undefined,
      },
      ruleCheckStatus: (r.ruleCheckStatus as CandidateItemModel['ruleCheckStatus']) || 'VALID',
      ruleViolationReasons: parseViolationReasons(r.ruleViolationReasons),
    };
  }

  /** Vùng giá đã chọn có phục vụ ZIP đích không, xét cả các vùng anh em trong cùng sheet */
  private async zipBlockReason(batchId: string, rate: CandidateItemModel, zip?: string): Promise<string | undefined> {
    if (!zip?.trim()) return undefined;
    const sheetName = rate.provenance.sheetName || '';
    const siblings = await this.prisma.candidateItem.findMany({
      where: { batchId, sourceSheetName: sheetName },
      select: { destZone: true, regionCode: true },
      distinct: ['destZone'],
    });
    const zone = (z: { destZone: string; regionCode: string }) => ({ partnerId: rate.partnerId, sheetName, ...z });
    const serves = zipFilter(siblings.map(zone), zip);
    return serves(zone(rate)) ? undefined : zipNotServedMessage(zip);
  }

  /**
   * Đại lý có bảng mã bưu chính → vùng cho đúng mã dịch vụ của cột này thì chỉ cột đúng vùng được báo giá.
   * Không có bảng cho mã đó: không kết luận gì, giữ nguyên cách cũ.
   */
  private async postcodeZone(rate: CandidateItemModel, zip?: string): Promise<{ block?: string; note?: string }> {
    const column = zonedColumn(rate.destZone, rate.regionCode);
    const digits = (zip ?? '').trim();
    if (!column || !rate.receiptId || !/^\d{3,4}$/.test(digits)) return {};
    const postcode = digits.padStart(4, '0');
    const base = { receiptId: rate.receiptId, ruleCategory: 'ZIP_ZONE_MAP', targetRegion: column.region };
    const scopes = column.region === 'NZ'
      ? [{ ...base, tiersJson: { contains: 'ZONE_GUIDE' } }]
      : column.codes.flatMap(codeSpellings).map((code) => ({ ...base, tiersJson: { contains: `"${code}"` } }));
    for (const scope of scopes) {
      const table = await this.prisma.surchargeRule.findFirst({ where: scope, select: { sourceSheetName: true } });
      if (!table) continue;
      const hits = await this.prisma.surchargeRule.findMany({ where: { ...scope, zipcodePattern: postcode } });
      if (hits.length === 0) return { block: `Postcode ${postcode} không có trong bảng vùng "${table.sourceSheetName}", cần hỏi đại lý vùng nào.` };
      const zones = [...new Set(hits.map((h) => h.zoneType ?? ''))];
      const where = `sheet "${hits[0].sourceSheetName}" dòng ${hits[0].sourceRowIndex}`;
      if (zones.length > 1) return { block: `Postcode ${postcode} được ghi nhiều vùng (${zones.join(', ')}) ở ${where}, cần hỏi đại lý.` };
      return column.zones.includes(zones[0])
        ? { note: `Postcode ${postcode} thuộc ${zones[0]} (${where}).` }
        : { block: `Postcode ${postcode} thuộc ${zones[0]} (${where}), cột giá này là ${column.zones.join(' + ')}.` };
    }
    // "gửi từ TP.HCM" là nơi gửi, không phải mã dịch vụ: cột có mã thật (AIR-AU…) mà không có bảng cho mã đó thì không đoán
    if (column.region !== 'AU' || column.codes.some((c) => /^[A-Z]{2,}(?:-[A-Z0-9]{1,6})+$/.test(c))) return {};
    return this.sheetZone(rate, column.zones, postcode);
  }

  /** Cột giá không ghi mã dịch vụ: tra bảng "ZONE …" cùng tên với sheet giá ("ZONE ÚC MEL" ↔ "CT ÚC MEL") */
  private async sheetZone(rate: CandidateItemModel, columnZones: string[], postcode: string): Promise<{ block?: string; note?: string }> {
    const base = { receiptId: rate.receiptId, ruleCategory: 'ZIP_ZONE_MAP', targetRegion: 'AU', tiersJson: { contains: '"scheme":"SHEET_ZONES"' } };
    const tables = (await this.prisma.surchargeRule.findMany({ where: base, select: { sourceSheetName: true }, distinct: ['sourceSheetName'] }))
      .map((t) => t.sourceSheetName)
      .filter((name): name is string => Boolean(name) && zoneTableServesSheet(name!, rate.provenance.sheetName || ''));
    if (tables.length === 0) return {};
    if (tables.length > 1) return { block: `Có ${tables.length} bảng vùng cùng khớp sheet giá này (${tables.join(', ')}), cần chọn bảng đúng.` };
    const hits = await this.prisma.surchargeRule.findMany({ where: { ...base, sourceSheetName: tables[0], zipcodePattern: postcode } });
    if (hits.length === 0) return { block: `Postcode ${postcode} không có trong bảng vùng "${tables[0]}", cần hỏi đại lý vùng nào.` };
    const zones = [...new Set(hits.map((h) => h.zoneType ?? ''))];
    const where = `sheet "${tables[0]}" dòng ${hits[0].sourceRowIndex}`;
    if (zones.length > 1) return { block: `Postcode ${postcode} được ghi nhiều vùng (${zones.join(', ')}) ở ${where}, cần hỏi đại lý.` };
    return columnZones.includes(zones[0])
      ? { note: `Postcode ${postcode} thuộc ${zones[0]} (${where}).` }
      : { block: `Postcode ${postcode} thuộc ${zones[0]} (${where}), cột giá này là ${columnZones.join(' + ')}.` };
  }

  private async loadRemoteZipContext(
    destinationZip: string | undefined,
    partnerIds: string[],
    regionHint: string,
    targetDate: string,
    rate: CandidateItemModel,
    isPreviewMode = false,
    receiptId?: string,
    memo?: RemoteZipMemo,
  ) {
    const partnersWithCatalog = new Set<string>();
    const remoteZipcodes = new Map<string, RemoteZipcodeModel>();
    const heldRemoteZones = new Map<string, string[]>();

    if (!destinationZip?.trim() || partnerIds.length === 0) {
      return { partnersWithCatalog, remoteZipcodes, heldRemoteZones };
    }

    // F217: so sánh nhiều dịch vụ của cùng một bảng thì tra danh sách vùng xa một lần cho bảng đó (memo theo lượt so sánh),
    // rồi lọc theo mã dịch vụ ở đây — cùng điều kiện "serviceCode rỗng hoặc đúng mã" như truy vấn từng dịch vụ trước đây.
    const previewScoped = isPreviewMode && Boolean(receiptId);
    const heldReceipt = (isPreviewMode ? receiptId : rate.receiptId) || '';
    const key = JSON.stringify([destinationZip, partnerIds, regionHint, targetDate, isPreviewMode, previewScoped ? receiptId : rate.receiptId || '', heldReceipt]);
    let pending = memo?.get(key);
    if (!pending) {
      pending = this.fetchRemoteZipRows(destinationZip, partnerIds, regionHint, targetDate, rate, isPreviewMode, previewScoped ? receiptId : undefined, heldReceipt);
      memo?.set(key, pending);
    }
    const rows = await pending;
    // Prisma bỏ qua điều kiện có giá trị undefined: dịch vụ không có mã thì mọi dòng đều khớp, như trước
    const servesService = (code: string | null) => rate.serviceCode === undefined || code === null || code === rate.serviceCode;

    for (const row of rows.catalog) {
      if (previewScoped || servesService(row.serviceCode)) partnersWithCatalog.add(row.partnerId);
    }

    for (const m of rows.matched) {
      if (!previewScoped && !servesService(m.serviceCode)) continue;
      if (!m.zipcodePattern) continue;
      const cleanPattern = m.zipcodePattern.trim().toUpperCase().replace(/\s+/g, '');
      const entry: RemoteZipcodeModel = {
        zipcode: m.zipcodePattern,
        zoneType: m.zoneType || 'REMOTE',
        surchargeAmount: m.surchargeAmount,
        surchargeUnit: m.surchargeUnit,
        currency: m.currency || 'VND',
        partnerId: m.partnerId,
        targetRegion: m.targetRegion,
        receiptId: m.receiptId,
        serviceCode: m.serviceCode,
        combinationMode: m.combinationMode,
      };
      remoteZipcodes.set(`${m.id}::${cleanPattern}`, entry);
    }

    // ZIP thuộc nhóm đang giữ lại: không được kết luận "không phải vùng xa"
    for (const row of rows.held) {
      if (!servesService(row.serviceCode)) continue;
      const zones = heldRemoteZones.get(row.partnerId) ?? [];
      const zone = row.zoneType || 'REMOTE';
      if (!zones.includes(zone)) heldRemoteZones.set(row.partnerId, [...zones, zone]);
    }

    return { partnersWithCatalog, remoteZipcodes, heldRemoteZones };
  }

  /** Dòng vùng xa của một bảng cho một mã ZIP, chưa lọc theo mã dịch vụ (lọc ở loadRemoteZipContext) */
  private async fetchRemoteZipRows(
    destinationZip: string,
    partnerIds: string[],
    regionHint: string,
    targetDate: string,
    rate: CandidateItemModel,
    isPreviewMode: boolean,
    previewReceiptId: string | undefined,
    heldReceipt: string,
  ) {
    const remoteScope: Record<string, unknown> = {
      partnerId: { in: partnerIds },
      ruleCategory: 'REMOTE_ZIPCODE',
      ruleStatus: isPreviewMode ? { in: ['ACTIVE', 'APPROVED', 'PENDING_REVIEW'] } : 'ACTIVE',
      targetRegion: { in: [regionHint, 'ALL', 'MULTI_ZONE'] },
      ...(previewReceiptId
        ? { receiptId: previewReceiptId }
        : {
            AND: [
              ...this.ruleEffectivity(targetDate).AND,
              { OR: [{ receiptId: null }, { receiptId: rate.receiptId || '' }] },
            ],
          }),
    };
    const keys = buildRemoteZipLookupKeys(destinationZip, regionHint);
    const [catalog, matched, held] = await Promise.all([
      this.prisma.surchargeRule.groupBy({ by: ['partnerId', 'serviceCode'], where: remoteScope }),
      this.prisma.surchargeRule.findMany({
        where: {
          ...remoteScope,
          OR: keys.map((k) => ({ zipcodePattern: k })),
        },
      }),
      this.prisma.surchargeRule.findMany({
        where: {
          partnerId: { in: partnerIds },
          ruleCategory: 'REMOTE_ZIPCODE',
          ruleStatus: { in: ['HOLD', 'NEED_REVIEW'] },
          targetRegion: { in: [regionHint, 'ALL', 'MULTI_ZONE'] },
          receiptId: heldReceipt,
          zipcodePattern: { in: keys },
        },
        select: { partnerId: true, zoneType: true, serviceCode: true },
      }),
    ]);
    return { catalog, matched, held };
  }

  private mapCountryInputToRegionCode(country?: string | null): string | null {
    const u = (country || '').trim().toUpperCase();
    if (!u) return null;
    if (europeanNames(u)) return 'EU';
    if (/^(US|USA|UNITED STATES|MỸ|HOA KỲ)(?:\b|$)/.test(u)) return 'USA';
    if (/^(GB|UK|UNITED KINGDOM|ANH|ENGLAND)(?:\b|$)/.test(u)) return 'UK';
    if (/^(AU|AUS|AUSTRALIA|ÚC)(?:\b|$)/.test(u)) return 'AU';
    if (/^(CA|CAN|CANADA)(?:\b|$)/.test(u)) return 'CANADA';
    if (/^(NZ|NZL|NEW ZEALAND|TÂN TÂY LAN)(?:\b|$)/.test(u)) return 'NZ';
    if (/^(EU|EUROPE|GERMANY|FRANCE|ITALY|SPAIN|NETHERLANDS|BELGIUM|POLAND|AUSTRIA|SWEDEN|DENMARK|ĐỨC|PHÁP|Ý|TÂY BAN NHA|CHÂU ÂU)(?:\b|$)/.test(u)) {
      return 'EU';
    }
    return 'OTHER_COUNTRY';
  }

  private async resolveCountryZones(country?: string | null, previewBatchId?: string) {
    // Bảng vùng của hãng ghi tên tiếng Anh: "Mỹ", "Nhật Bản" tra như "USA", "Japan"
    const clean = englishCountryName(country?.trim() || '');
    if (!clean) {
      return {
        countryTerms: [] as string[],
        matchedZones: [] as string[],
        carrierMatchedZones: new Map<string, CountryZoneRow[]>(),
        czHits: [] as Array<{
          partnerId: string;
          carrierCode: string;
          serviceName: string | null;
          countryName: string;
          zoneCode: string;
          sourceSheetName: string;
        }>,
      };
    }

    const upper = clean.toUpperCase();
    let countryTerms = [clean];
    if (upper === 'USA' || upper === 'US' || upper === 'UNITED STATES') {
      countryTerms = ['USA', 'United States', 'U.S.A'];
    } else if (upper === 'UK' || upper === 'UNITED KINGDOM') {
      countryTerms = ['United Kingdom', 'UK', 'Great Britain', 'England'];
    } else if (upper === 'AU' || upper === 'AUSTRALIA') {
      countryTerms = ['Australia'];
    } else if (upper === 'NZ' || upper === 'NEW ZEALAND') {
      countryTerms = ['New Zealand'];
    } else {
      countryTerms = europeanNames(clean) ?? countryTerms;
    }

    const batchFilter = previewBatchId ? { id: previewBatchId } : { batchStatus: 'ACTIVE' };

    const found = await this.prisma.countryZoneMapping.findMany({
      where: {
        receipt: { batches: { some: batchFilter } },
        OR: countryTerms.map((term) => ({ countryName: { contains: term.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) } })),
      },
      take: 200,
    });
    // "Korea" / "Hàn Quốc" là Hàn Quốc: dòng "Korea, North" của bảng vùng chỉ dùng khi hỏi đích danh Triều Tiên
    const wantsNorthKorea = /north|dprk|triều tiên|bắc/iu.test(country || '');
    const northKorea = /korea.*(?:north|d\.?p\.?r)|north\s*korea|dprk/i;
    const czRows = found.filter(
      (z) => countryTerms.some((term) => namesCountry(z.countryName, term)) && (wantsNorthKorea || !northKorea.test(z.countryName)),
    );

    const matchedZones = Array.from(
      new Set(czRows.filter((z) => z.zoneCode !== 'NOT_SERVICED').map((z) => z.zoneCode.toUpperCase())),
    );
    const carrierMatchedZones = new Map<string, typeof czRows>();
    for (const z of czRows) {
      for (const key of [`${z.partnerId}:${z.carrierCode}`, `CARRIER:${z.carrierCode}`].map((k) => k.toUpperCase())) {
        if (!carrierMatchedZones.has(key)) carrierMatchedZones.set(key, []);
        carrierMatchedZones.get(key)!.push(z);
      }
    }

    return {
      countryTerms,
      matchedZones,
      carrierMatchedZones,
      czHits: czRows.map((z) => ({
        partnerId: z.partnerId,
        carrierCode: z.carrierCode,
        serviceName: z.serviceName,
        countryName: z.countryName,
        zoneCode: z.zoneCode,
        sourceSheetName: z.sourceSheetName,
      })),
    };
  }

  private matchesExactToken(haystackUpper: string, needleUpper: string): boolean {
    if (haystackUpper === needleUpper) return true;
    const escaped = needleUpper.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![A-Z0-9])${escaped}(?![A-Z0-9])`).test(haystackUpper);
  }

  private shouldIncludeRateForCountry(
    r: { partnerId: string; carrierCode: string | null; regionCode: string; destZone: string; serviceName: string; sourceSheetName: string },
    country: string | null | undefined,
    regionHint: string | null | undefined,
    countryTerms: string[],
    carrierMatchedZones: Map<string, CountryZoneRow[]>,
  ): boolean {
    if (!country) return true;
    const european = europeanNames(country);
    if (european && r.regionCode === 'EU') {
      const sheetZones = (carrierMatchedZones.get(`${r.partnerId}:${r.carrierCode || ''}`.toUpperCase()) ?? [])
        .concat(carrierMatchedZones.get(`${r.partnerId}:CARRIER`.toUpperCase()) ?? [])
        .filter((z) => z.sourceSheetName === r.sourceSheetName);
      return europeanColumnServes(r.destZone, european, sheetZones) ?? true;
    }
    if (r.regionCode !== 'MULTI_ZONE') {
      const expectedCountryRegion = this.mapCountryInputToRegionCode(country);
      if (expectedCountryRegion === 'OTHER_COUNTRY') {
        return false; // Never leak AU/US/EU rates into non-listed country queries like Japan!
      }
      if (expectedCountryRegion && r.regionCode !== expectedCountryRegion) {
        if (!(expectedCountryRegion === 'UK' && r.regionCode === 'EU')) {
          return false;
        }
      }
      return true;
    }

    if (sheetNamesCountry(r.sourceSheetName, country)) return true;

    // Cột ghi rõ mã nước ("Zone 1- HK", "Zone 3-JP/CN/TW/KR"): chỉ dành cho các nước đó, dù bảng vùng xếp nước khác cùng zone
    const listed = labelServes(r.destZone, country);
    if (listed !== undefined) return listed;

    const destUpper = r.destZone.toUpperCase();
    const partnerCarrierZones =
      carrierMatchedZones.get(`${r.partnerId}:${r.carrierCode || ''}`.toUpperCase()) ||
      carrierMatchedZones.get(`CARRIER:${r.carrierCode || ''}`.toUpperCase());

    const directMatch =
      countryTerms.some((t) => !/^(?:áo|ý)$/i.test(t) && this.matchesExactToken(destUpper, t.toUpperCase())) ||
      (regionHint ? destUpper === regionHint : false);

    const zones = zonesForRate(partnerCarrierZones ?? [], { serviceName: r.serviceName, sheetName: r.sourceSheetName });
    if (zones.length > 0) {
      const matchedZone = zones.some((z) =>
        this.matchesExactToken(destUpper, z),
      );
      return matchedZone || directMatch;
    }

    return directMatch;
  }

  async compareQuotes(input: {
    region: string;
    country?: string;
    weightKg: number;
    lengthCm?: number;
    widthCm?: number;
    heightCm?: number;
    commodityCode?: string;
    /** goods_key của loại hàng đã chọn: đại lý trùng mã mà khác tên không bị cộng phí của mình */
    commodityKey?: string;
    itemCount?: number;
    packageCount?: number;
    destinationZip?: string;
    requireVat?: boolean;
    shipDate?: string;
    batchId?: string;
    cliffPolicy?: CliffPolicy;
    markupPercent?: number;
    /** Mức lời theo tuyến (chính sách giá); có thì dùng thay cho markupPercent */
    markupFor?: (region: string) => number;
    /** Phí nhập tay cho lô này, cộng vào mọi lựa chọn (đã kiểm quyền ở controller) */
    manualFees?: ManualFeeInput[];
    manualFeesBy?: string;
  }) {
    const targetDate = input.shipDate?.trim() || vnToday();
    const markupPct = input.markupPercent && input.markupPercent > 0 ? input.markupPercent : 0;
    const pctFor = (region: string) => (input.markupFor ? input.markupFor(region) : markupPct);

    const previewBatchId = input.batchId?.trim() || undefined;
    const selectedBatch = previewBatchId
      ? await this.prisma.candidateBatch.findUnique({ where: { id: previewBatchId }, select: { batchStatus: true, effectiveFrom: true, effectiveTo: true } })
      : null;
    const isPreviewMode = Boolean(previewBatchId) && !(selectedBatch?.batchStatus === 'ACTIVE' && inEffect(selectedBatch, targetDate));

    // Optional country -> zone lookup for MULTI_ZONE matching + unserviced / missing zone reporting
    const { countryTerms, matchedZones, carrierMatchedZones, czHits } =
      await this.resolveCountryZones(input.country, previewBatchId);

    const whereRates: Record<string, unknown> = {
      ruleCheckStatus: { not: 'ERROR' },
      batch: previewBatchId
        ? { id: previewBatchId }
        : {
            batchStatus: 'ACTIVE',
            AND: [
              { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: targetDate } }] },
              { OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }] },
            ],
          },
    };

    if (input.region && input.region !== 'ALL') {
      const targetRegions = input.region === 'UK' ? ['UK', 'EU'] : [input.region];
      whereRates.regionCode =
        matchedZones.length > 0
          ? { in: [...targetRegions, 'MULTI_ZONE'] }
          : { in: targetRegions };
    }

    const allRates = await this.withBatchInfo(
      await this.prisma.candidateItem.findMany({
        where: whereRates,
        orderBy: [{ batch: { versionNumber: 'desc' } }, { batch: { createdAt: 'desc' } }, { weightFrom: 'asc' }],
      }),
    );
    // Hạn bảng giá và nơi nhận hàng của từng đợt, để tin nhắn khách ghi hạn báo giá và kho nhận
    const batchInfo = new Map(
      allRates.map((r) => [r.batchId, { validTo: r.batch?.effectiveTo ?? null, filename: r.batch?.receipt?.sourceFilename ?? '' }]),
    );
    // Nước nhận phải loại được sheet của nước khác, kể cả khi để "Tất cả tuyến"
    const rawRates = allRates.filter(
      (r) => !isLocalDelivery(r.destZone) && destinationMatch(input.country || '', r) !== 'OTHER_COUNTRY',
    );
    // Tên đại lý cho người đọc ("Đại lý Thử A"), không phải mã nội bộ ("DAI_LY_THU_A")
    const partnerDisplay = new Map<string, string>();
    for (const r of allRates) {
      const name = PARTNER_CATALOG[r.partnerId] || r.batch?.receipt?.partnerName?.trim();
      if (name && !partnerDisplay.has(r.partnerId)) partnerDisplay.set(r.partnerId, name);
    }

    const ruleStatusFilter = isPreviewMode ? ['ACTIVE', 'APPROVED', 'PENDING_REVIEW'] : ['ACTIVE'];
    const [rawComms, rawMandatory, rawBlocking, rawExemptions] = await Promise.all([
      this.prisma.surchargeRule.findMany({
        where: {
          ruleCategory: { in: ['COMMODITY', 'IMPORT_SURCHARGE'] },
          ruleStatus: { in: isPreviewMode ? [...ruleStatusFilter, 'HOLD'] : ['ACTIVE'] },
          ...(isPreviewMode ? {} : this.ruleEffectivity(targetDate)),
        },
      }),
      this.prisma.surchargeRule.findMany({
        where: { ruleCategory: 'MANDATORY_FEE', ruleStatus: 'ACTIVE', ...this.ruleEffectivity(targetDate) },
      }),
      this.prisma.surchargeRule.findMany({
        where: {
          ...this.ruleEffectivity(targetDate),
          OR: [
            { ruleCategory: 'MANDATORY_FEE', ruleStatus: { in: ['HOLD', 'NEED_REVIEW', 'PENDING_REVIEW', 'APPROVED'] } },
            {
              ruleCategory: 'UNSUPPORTED_RULE',
              ruleStatus: { in: ['NEED_REVIEW', 'HOLD'] },
              chargeScope: 'MANDATORY_BASELINE',
            },
          ],
        },
      }),
      this.prisma.surchargeRule.findMany({
        where: {
          ruleCategory: 'EXEMPTION',
          ruleStatus: { in: ruleStatusFilter },
        },
      }),
    ]);

    const commodities: SurchargeCommodityModel[] = rawComms.map((c) => ({
      partnerId: c.partnerId,
      receiptId: c.receiptId,
      serviceCode: c.serviceCode,
      targetRegion: c.targetRegion,
      commodityCode: c.commodityCode || '',
      commodityNameVi: c.commodityNameVi || '',
      surchargeAmount: c.surchargeAmount,
      surchargeUnit: (c.surchargeUnit as SurchargeCommodityModel['surchargeUnit']) || 'PER_KG',
      currency: c.currency || 'VND',
      minSurchargeAmount: c.minSurchargeAmount ?? null,
      tiersJson: c.tiersJson ?? null,
      sourceSheetName: c.sourceSheetName || undefined,
      notes: c.notes || undefined,
    }));

    const mandatoryByPartner = new Map<string, MandatoryFeeModel[]>();
    for (const f of rawMandatory) {
      if (!mandatoryByPartner.has(f.partnerId)) mandatoryByPartner.set(f.partnerId, []);
      mandatoryByPartner.get(f.partnerId)!.push({
        partnerId: f.partnerId,
        receiptId: f.receiptId,
        serviceCode: f.serviceCode,
        ruleCategory: f.ruleCategory,
        ruleStatus: f.ruleStatus,
        combinationMode: f.combinationMode,
        commodityCode: f.commodityCode || 'FEE',
        commodityNameVi: f.commodityNameVi || f.commodityCode || 'Phụ phí bắt buộc',
        targetRegion: f.targetRegion,
        surchargeAmount: f.surchargeAmount,
        surchargeUnit: (f.surchargeUnit as MandatoryFeeModel['surchargeUnit']) || 'PER_KG',
        minSurchargeAmount: f.minSurchargeAmount ?? null,
        currency: f.currency || 'VND',
        sourceSheetName: f.sourceSheetName || undefined,
        sourceRowIndex: f.sourceRowIndex || undefined,
        notes: f.notes || undefined,
      });
    }

    const blockingByPartner = new Map<
      string,
      NonNullable<CalculateQuoteOptions['blockingSheetRules']>
    >();
    if (!isPreviewMode) {
      for (const blk of rawBlocking) {
        if (!blockingByPartner.has(blk.partnerId)) blockingByPartner.set(blk.partnerId, []);
        blockingByPartner.get(blk.partnerId)!.push({
          partnerId: blk.partnerId,
          receiptId: blk.receiptId,
          serviceCode: blk.serviceCode,
          targetRegion: blk.targetRegion,
          ruleCategory: blk.ruleCategory,
          ruleStatus: blk.ruleStatus,
          commodityNameVi: blk.commodityNameVi || blk.commodityCode || 'Quy tắc chưa hỗ trợ',
          sourceSheetName: blk.sourceSheetName || undefined,
          notes: blk.notes || undefined,
        });
      }
    }

    // Group rates by serviceCode
    const allMapped: CandidateItemModel[] = [];
    for (const r of rawRates) {
      if (
        !this.shouldIncludeRateForCountry(
          r,
          input.country,
          input.region,
          countryTerms,
          carrierMatchedZones,
        )
      ) {
        continue;
      }
      allMapped.push(this.mapRawCandidateItem(r));
    }

    const resolvedAll = await this.applyActiveFuelRules(allMapped, targetDate);
    const byService = new Map<string, CandidateItemModel[]>();
    for (const item of resolvedAll) {
      if (!byService.has(item.serviceCode)) byService.set(item.serviceCode, []);
      byService.get(item.serviceCode)!.push(item);
    }

    const comparisons = [];
    const remoteZipMemo: RemoteZipMemo = new Map();
    const zipZone = (rate: CandidateItemModel) => ({
      partnerId: rate.partnerId,
      sheetName: rate.provenance.sheetName || '',
      destZone: rate.destZone,
      regionCode: rate.regionCode,
    });
    const servesDestinationZip = zipFilter([...byService.values()].map((r) => zipZone(r[0])), input.destinationZip);
    const coverageByBatch = await this.loadCoverage([...byService.values()].map((r) => r[0].batchId));
    const fxFor = await this.fxForServices(
      [...byService.values()].map((r) => r[0].batchId),
      await this.loadActiveFxRatesMap(),
    );
    const sheetOrigins = await this.titleOrigins([...byService.values()].map((r) => ({ receiptId: r[0].receiptId, sheetName: r[0].provenance.sheetName })));
    const commodityLabel = await this.commodityLabel(input.commodityCode, input.commodityKey);
    const commodityOwners = await this.commodityOwners(input.commodityCode, input.commodityKey);
    // Mã theo số dòng trùng giữa các đại lý: chỉ áp cho đại lý có đúng loại hàng đã chọn (cùng mã, cùng tên)
    const sameGoods = (c: { commodityCode: string; commodityNameVi?: string | null }) =>
      !input.commodityKey || c.commodityCode !== input.commodityCode || goodsKey(c.commodityCode, c.commodityNameVi) === input.commodityKey;
    const chosenGoods = commodities.filter(sameGoods);
    for (const [svcCode, serviceRates] of byService.entries()) {
      try {
        // Cùng quy tắc với báo giá chi tiết: một bảng, kèm cảnh báo nếu còn bảng khác dùng song song
        const { rows: svcRates, tableCount: parallelTables } = newestTableOnly(serviceRates);
        const sheetName = svcRates[0].provenance.sheetName || '';
        const { partnersWithCatalog, remoteZipcodes, heldRemoteZones } = await this.loadRemoteZipContext(
          input.destinationZip, [svcRates[0].partnerId],
          resolvePostalRegion(input.country, svcRates[0].regionCode), targetDate, svcRates[0],
          isPreviewMode, svcRates[0].receiptId, remoteZipMemo,
        );
        const exemptFlags: string[] = [];
        for (const ex of rawExemptions) {
          if (ex.partnerId !== svcRates[0].partnerId) continue;
          if (ex.receiptId && svcRates[0].receiptId && ex.receiptId !== svcRates[0].receiptId) continue;
          if (!this.isReviewedRule(ex, isPreviewMode)) continue;
          if (ex.sourceSheetName && sheetName && ex.sourceSheetName.toLowerCase() !== sheetName.toLowerCase()) continue;
          if (ex.tiersJson) {
            try {
              const p = JSON.parse(ex.tiersJson) as { exemptFlags?: string[] };
              if (Array.isArray(p.exemptFlags)) {
                for (const fl of p.exemptFlags) if (!exemptFlags.includes(fl)) exemptFlags.push(fl);
              }
            } catch {
              // ignore
            }
          }
        }

        const context = coverageByBatch.get(svcRates[0].batchId);
        const byPostcode = await this.postcodeZone(svcRates[0], input.destinationZip);
        const zipBlock = servesDestinationZip(zipZone(svcRates[0]))
          ? byPostcode.block
          : zipNotServedMessage(input.destinationZip!);
        const coverage = context
          ? quoteCoverage(context, svcRates[0].provenance.sheetName || '', { weightKg: input.weightKg, lengthCm: input.lengthCm, widthCm: input.widthCm, heightCm: input.heightCm, packageCount: input.packageCount }, svcRates[0].dimDivisor, svcRates[0].regionCode, input.country, svcRates[0].serviceCode)
          : null;
        const request: QuoteRequestModel = {
          serviceCode: svcCode,
          region: svcRates[0].regionCode,
          countryHint: input.country,
          weightKg: input.weightKg,
          lengthCm: input.lengthCm,
          widthCm: input.widthCm,
          heightCm: input.heightCm,
          commodityCode: input.commodityCode,
          commodityLabel,
          itemCount: input.itemCount,
          packageCount: input.packageCount,
          destinationZip: input.destinationZip,
          requireVat: input.requireVat,
          shipDate: targetDate,
          cliffPolicy: input.cliffPolicy,
        };
        // Cùng quy tắc điểm đến với báo giá chi tiết, để bảng so sánh không ra giá mà chi tiết từ chối
        const destination = await this.resolveP0DestinationContext({
          req: request, rates: svcRates, batchId: svcRates[0].batchId, receiptId: svcRates[0].receiptId,
        });
        const destinationBlock = destination.blockReason
          ?? (destination.effectiveServiceCode !== svcCode
            ? `ZIP ${input.destinationZip} đi theo cột giá khác trên sheet "${sheetName}".`
            : undefined);
        const res = this.engine.calculateQuote(
          request,
          svcRates,
          chosenGoods,
          remoteZipcodes,
          mandatoryByPartner.get(svcRates[0].partnerId) || [],
          {
            partnerHasRemoteCatalog: partnersWithCatalog.has(svcRates[0].partnerId),
            heldRemoteZones: heldRemoteZones.get(svcRates[0].partnerId),
            fxRates: fxFor(svcRates[0].batchId, svcRates[0].provenance.sheetName || ''),
            exemptFlags,
            isOpsConfirmedBatch: !isPreviewMode,
            blockingSheetRules: blockingByPartner.get(svcRates[0].partnerId) || [],
            commodityOwners,
            preflightAssumptions: [
              ...(parallelTables > 1 ? [parallelTablesAssumption(parallelTables, sheetName)] : []),
              ...(coverage?.assumptions ?? []),
              ...(byPostcode.note ? [{ code: 'POSTCODE_ZONE', messageVi: byPostcode.note, priceImpact: 'NEUTRAL' as const }] : []),
              ...(isNorthCaliOutside(svcRates[0].provenance.sheetName || '', input.destinationZip || '') && !zipBlock
                && /ngoài\s*cali/i.test(svcRates[0].destZone)
                ? [northCaliAssumption(input.destinationZip!)]
                : []),
              ...(destinationMatch(input.country || '', svcRates[0]) === 'UNCONFIRMED'
                ? [{
                    code: 'DESTINATION_UNCONFIRMED',
                    messageVi: 'Chưa xác minh tuyến này có nhận hàng đi ' + (input.country || '') + '. Kiểm tra trước khi báo khách.',
                    priceImpact: 'UNKNOWN' as const,
                    sourceRef: 'Sheet ' + (svcRates[0].provenance.sheetName || ''),
                  }]
                : []),
            ],
            preflightBlockReason: destinationBlock ?? zipBlock ?? coverage?.blockReason ?? undefined,
            skipRemoteZipCheck: destination.skipRemoteZipCheck,
          },
        );
        const optionPct = pctFor(res.region);
        // Phí nhập tay cộng như ở Tính giá nhanh: không gỡ cờ chặn; lựa chọn tính bằng ngoại tệ thì khóa
        const manual = applyManualFees({
          fees: input.manualFees ?? [],
          chargeableWeightKg: res.chargeableWeightKg,
          currency: res.currency,
          isQuotable: res.isQuotable,
          costFinal: res.level3FinalAllin ?? null,
          markupPercent: optionPct,
          vatMode: quoteVatMode(res.breakdown),
          vatPercent: res.appliedVatPercent,
          enteredBy: input.manualFeesBy,
        });
        if (manual.breakdown.length > 0) {
          res.assumptions.push(...manual.assumptions);
          if (manual.blockReason) {
            res.isQuotable = false;
            res.quoteStatus = 'BLOCKED';
            res.unquotableReason = res.unquotableReason || manual.blockReason;
          }
          if (res.isQuotable && res.quoteStatus === 'QUOTABLE' && manual.assumptions.length > 0) res.quoteStatus = 'QUOTABLE_WITH_ASSUMPTIONS';
        }
        const costFinal = manual.breakdown.length > 0 ? manual.costFinal : (res.level3FinalAllin ?? null);
        const sellPrice = res.isQuotable ? manual.sellPrice : null;
        comparisons.push({
          partner_id: res.partnerId,
          partner_name: partnerDisplay.get(res.partnerId) || res.partnerName,
          service_code: res.serviceCode,
          service_name: res.serviceName,
          dest_zone: svcRates[0].destZone,
          region: res.region,
          currency: res.currency,
          chargeable_weight_kg: res.chargeableWeightKg,
          level1_raw_rate: res.level1RawRate,
          level2_baseline_allin: res.level2BaselineAllin ?? null,
          level3_final_allin: costFinal,
          markup_percent: optionPct,
          sell_price: sellPrice,
          fuel_status: res.fuelStatus,
          vat_note: vatNote(res.breakdown),
          quote_status: res.quoteStatus,
          confidence: res.confidence,
          is_quotable: res.isQuotable,
          unquotable_reason: res.unquotableReason || null,
          assumptions: res.assumptions,
          sheet_name: res.provenance.sheetName,
          cell_address: res.provenance.cellAddress,
          price_list_valid_to: batchInfo.get(svcRates[0].batchId)?.validTo ?? null,
          origin: (() => {
            const o =
              originOf(`${batchInfo.get(svcRates[0].batchId)?.filename ?? ''} ${res.serviceName} ${res.provenance.sheetName ?? ''}`) ??
              sheetOrigins.get(`${svcRates[0].receiptId}|${svcRates[0].provenance.sheetName}`);
            return o ? ORIGIN_LABEL[o] : null;
          })(),
        });
      } catch (err) {
        // Một dịch vụ lỗi không làm hỏng cả bảng so sánh, nhưng phải để lại dấu: lựa chọn này đang bị thiếu
        this.logger.error(`Bỏ qua dịch vụ ${svcCode} khi so sánh giá: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Also include explicit BLOCKED rows for country_zone hits that lack rate columns or are '-' NOT_SERVICED (e.g. Japan -> UPS Zone 3A)
    const blockedCountryRoutes = [];
    if (input.country && comparisons.length === 0 && czHits.length > 0) {
      const seenBlk = new Set<string>();
      for (const hit of czHits) {
        const blkKey = `${hit.partnerId}::${hit.sourceSheetName}::${hit.zoneCode}`;
        if (seenBlk.has(blkKey)) continue;
        seenBlk.add(blkKey);
        const reason =
          hit.zoneCode === 'NOT_SERVICED'
            ? `Hãng ${hit.partnerId} (${hit.sourceSheetName}) không phục vụ "${hit.countryName}" (ký hiệu "-").`
            : `Quốc gia "${hit.countryName}" thuộc ${hit.zoneCode} trên sheet ${hit.sourceSheetName}, nhưng bảng giá chưa có cột cước cho ${hit.zoneCode}.`;
        blockedCountryRoutes.push({
          partner_id: hit.partnerId,
          partner_name: partnerDisplay.get(hit.partnerId) || PARTNER_CATALOG[hit.partnerId] || hit.partnerId,
          service_code: `${hit.partnerId}_${hit.sourceSheetName}_${hit.zoneCode}`,
          service_name: `${hit.partnerId} · ${hit.sourceSheetName} (${hit.serviceName || hit.zoneCode})`,
          dest_zone: hit.zoneCode,
          region: 'MULTI_ZONE',
          currency: 'VND',
          chargeable_weight_kg: input.weightKg,
          level1_raw_rate: 0,
          level2_baseline_allin: null,
          level3_final_allin: null,
          markup_percent: markupPct,
          sell_price: null,
          fuel_status: 'UNKNOWN',
          quote_status: 'BLOCKED',
          confidence: 'FROM_FILE',
          is_quotable: false,
          unquotable_reason: reason,
          assumptions: [],
          sheet_name: hit.sourceSheetName,
          cell_address: 'T..X',
        });
      }
      comparisons.push(...blockedCountryRoutes);
    }

    // Sort: Quotable cheapest first, then unquotable
    comparisons.sort(compareOptions);
    const sorted = comparisons.slice();

    return {
      target_date: targetDate,
      matched_zones: matchedZones,
      markup_percent: markupPct,
      total_options: comparisons.length,
      options: sorted.map((option) => {
        const blocked = exportBlockReason({ ...option, is_preview: isPreviewMode });
        return {
          ...option,
          export_block_reason: blocked,
          customer_message: blocked ? null : buildCustomerMessage(option, sorted, { ...input, today: vnToday() }),
        };
      }),
    };
  }

  /**
   * Natural-language smart query strictly grounded in ACTIVE P0 rates (BE-32 / RV-02):
   * AI parses user intent -> deterministic Code queries P0 & computes quotes (zero AI number guessing).
   */
  async smartQueryQuotes(input: {
    query: string;
    weightKg?: number;
    requireVat?: boolean;
    markupPercent?: number;
    shipDate?: string;
  }) {
    const intent = await this.aiGateway.parseNaturalQuoteQuery(input.query);
    const effectiveWeightKg = intent.weight_kg ?? input.weightKg ?? 2.0;
    const targetDate = input.shipDate?.trim() || vnToday();
    const markupPct = input.markupPercent && input.markupPercent > 0 ? input.markupPercent : 0;

    const { countryTerms, matchedZones, carrierMatchedZones } =
      await this.resolveCountryZones(intent.country);

    const whereRates: Record<string, unknown> = {
      ruleCheckStatus: { not: 'ERROR' },
      batch: {
        batchStatus: 'ACTIVE',
        AND: [
          { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: targetDate } }] },
          { OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }] },
        ],
      },
    };

    if (intent.carrier_filter) {
      whereRates.carrierCode = intent.carrier_filter;
    }

    if (intent.region && intent.region !== 'ALL') {
      const targetRegions =
        intent.region === 'UK' ? ['UK', 'EU'] : [intent.region];
      whereRates.regionCode =
        matchedZones.length > 0 ? { in: [...targetRegions, 'MULTI_ZONE'] } : { in: targetRegions };
    } else if (matchedZones.length > 0 && intent.country) {
      // "Mỹ" tra như "USA": giữ cả bảng riêng tuyến của nước đó, không chỉ bảng theo zone
      const named = englishCountryName(intent.country);
      const home = this.mapCountryInputToRegionCode(named);
      const homeRegions = !home || home === 'OTHER_COUNTRY' ? [] : [home];
      whereRates.regionCode = { in: ['MULTI_ZONE', named.toUpperCase(), ...homeRegions] };
    }
    // Cùng điều kiện dòng giá (tuyến, hãng) để chỉ nhắc bảng chờ hiệu lực của đúng tuyến đang hỏi (F267)
    const { batch: _activeBatch, ...scheduledItemWhere } = whereRates;

    const allRates = await this.withBatchInfo(
      await this.prisma.candidateItem.findMany({
        where: whereRates,
        orderBy: [{ batch: { versionNumber: 'desc' } }, { batch: { createdAt: 'desc' } }, { weightFrom: 'asc' }],
      }),
    );
    // Nước nhận phải loại được sheet của nước khác, kể cả khi để "Tất cả tuyến"
    const rawRates = allRates.filter(
      (r) => !isLocalDelivery(r.destZone) && destinationMatch(intent.country || '', r) !== 'OTHER_COUNTRY',
    );
    // Tên đại lý cho người đọc ("Happy Trains"), không phải mã nội bộ ("HAPPY_TRAINS")
    const partnerDisplay = new Map<string, string>();
    for (const r of rawRates) {
      const name = PARTNER_CATALOG[r.partnerId] || r.batch?.receipt?.partnerName?.trim();
      if (name && !partnerDisplay.has(r.partnerId)) partnerDisplay.set(r.partnerId, name);
    }

    const [rawComms, rawMandatory, rawBlocking, rawNotes] = await Promise.all([
      this.prisma.surchargeRule.findMany({
        where: { ruleCategory: { in: ['COMMODITY', 'IMPORT_SURCHARGE'] }, ruleStatus: 'ACTIVE', ...this.ruleEffectivity(targetDate) },
      }),
      this.prisma.surchargeRule.findMany({ where: { ruleCategory: 'MANDATORY_FEE', ruleStatus: 'ACTIVE', ...this.ruleEffectivity(targetDate) } }),
      this.prisma.surchargeRule.findMany({
        where: {
          ...this.ruleEffectivity(targetDate),
          OR: [
            { ruleCategory: 'MANDATORY_FEE', ruleStatus: { in: ['HOLD', 'NEED_REVIEW', 'PENDING_REVIEW', 'APPROVED'] } },
            {
              ruleCategory: 'UNSUPPORTED_RULE',
              ruleStatus: { in: ['NEED_REVIEW', 'HOLD'] },
              chargeScope: 'MANDATORY_BASELINE',
            },
          ],
        },
      }),
      this.prisma.surchargeRule.findMany({
        where: {
          ruleCategory: {
            in: ['MANDATORY_FEE', 'COMMODITY', 'IMPORT_SURCHARGE', 'CONDITION_NOTE', 'UNSUPPORTED_RULE'],
          },
          ruleStatus: { in: ['ACTIVE', 'HOLD', 'NEED_REVIEW', 'PENDING_REVIEW', 'APPROVED'] },
        ...this.ruleEffectivity(targetDate),
        },
        take: 150,
      }),
    ]);

    const commodities: SurchargeCommodityModel[] = rawComms.map((c) => ({
      partnerId: c.partnerId,
      receiptId: c.receiptId,
      serviceCode: c.serviceCode,
      targetRegion: c.targetRegion,
      commodityCode: c.commodityCode || '',
      commodityNameVi: c.commodityNameVi || '',
      surchargeAmount: c.surchargeAmount,
      surchargeUnit: (c.surchargeUnit as SurchargeCommodityModel['surchargeUnit']) || 'PER_KG',
      currency: c.currency || 'VND',
      minSurchargeAmount: c.minSurchargeAmount ?? null,
      tiersJson: c.tiersJson ?? null,
      sourceSheetName: c.sourceSheetName || undefined,
      notes: c.notes || undefined,
    }));

    const mandatoryByPartner = new Map<string, MandatoryFeeModel[]>();
    for (const f of rawMandatory) {
      if (!mandatoryByPartner.has(f.partnerId)) mandatoryByPartner.set(f.partnerId, []);
      mandatoryByPartner.get(f.partnerId)!.push({
        partnerId: f.partnerId,
        receiptId: f.receiptId,
        serviceCode: f.serviceCode,
        ruleCategory: f.ruleCategory,
        ruleStatus: f.ruleStatus,
        combinationMode: f.combinationMode,
        commodityCode: f.commodityCode || 'FEE',
        commodityNameVi: f.commodityNameVi || f.commodityCode || 'Phụ phí bắt buộc',
        targetRegion: f.targetRegion,
        surchargeAmount: f.surchargeAmount,
        surchargeUnit: (f.surchargeUnit as MandatoryFeeModel['surchargeUnit']) || 'PER_KG',
        minSurchargeAmount: f.minSurchargeAmount ?? null,
        currency: f.currency || 'VND',
        sourceSheetName: f.sourceSheetName || undefined,
        sourceRowIndex: f.sourceRowIndex || undefined,
        notes: f.notes || undefined,
      });
    }

    const blockingByPartner = new Map<
      string,
      NonNullable<CalculateQuoteOptions['blockingSheetRules']>
    >();
    for (const blk of rawBlocking) {
      if (!blockingByPartner.has(blk.partnerId)) blockingByPartner.set(blk.partnerId, []);
      blockingByPartner.get(blk.partnerId)!.push({
        partnerId: blk.partnerId,
        receiptId: blk.receiptId,
        serviceCode: blk.serviceCode,
        targetRegion: blk.targetRegion,
        ruleCategory: blk.ruleCategory,
        ruleStatus: blk.ruleStatus,
        commodityNameVi: blk.commodityNameVi || blk.commodityCode || 'Quy tắc chưa hỗ trợ',
        sourceSheetName: blk.sourceSheetName || undefined,
        notes: blk.notes || undefined,
      });
    }

    const notesByPartner = new Map<string, ExcelNoteSummary[]>();
    for (const n of rawNotes) {
      if (!notesByPartner.has(n.partnerId)) notesByPartner.set(n.partnerId, []);
      notesByPartner.get(n.partnerId)!.push({
        category: n.ruleCategory,
        title: n.commodityNameVi || n.commodityCode || 'Lưu ý',
        amount: n.ruleStatus === 'ACTIVE' && n.surchargeAmount > 0 ? n.surchargeAmount : null,
        min_amount: n.ruleStatus === 'ACTIVE' && (n.minSurchargeAmount ?? 0) > 0 ? n.minSurchargeAmount : null,
        unit: n.surchargeUnit,
        currency: n.currency || 'VND',
        source_sheet: n.sourceSheetName,
        source_row: n.sourceRowIndex,
        notes: n.notes || '',
        is_ai_extracted: (n.notes || '').startsWith('[AI'),
      });
    }

    const allMapped: CandidateItemModel[] = [];
    for (const r of rawRates) {
      if (
        !this.shouldIncludeRateForCountry(
          r,
          intent.country,
          intent.region,
          countryTerms,
          carrierMatchedZones,
        )
      ) {
        continue;
      }
      if (intent.service_variant === 'DOC' && !/TÀI LIỆU|_DOC_/i.test(`${r.serviceName} ${r.serviceCode}`)) {
        continue;
      }
      // Hỏi gửi hàng/kiện: chỉ loại dịch vụ riêng cho tài liệu. Đa số bảng giá không ghi chữ "HÀNG HÓA",
      // nên bắt buộc có chữ đó sẽ làm mất hết kết quả (VD: "Malaysia 30kg mỹ phẩm" ra 0 gói)
      if (intent.service_variant === 'PKG' && /TÀI LIỆU|_DOC_/i.test(`${r.serviceName} ${r.serviceCode}`)) {
        continue;
      }
      allMapped.push(this.mapRawCandidateItem(r));
    }

    const resolvedAll = await this.applyActiveFuelRules(allMapped, targetDate);
    const byService = new Map<string, CandidateItemModel[]>();
    for (const item of resolvedAll) {
      if (!byService.has(item.serviceCode)) byService.set(item.serviceCode, []);
      byService.get(item.serviceCode)!.push(item);
    }

    const remoteZipcodes = new Map<string, RemoteZipcodeModel>();
    const evaluated: Array<{
      partner_id: string;
      partner_name: string;
      service_code: string;
      service_name: string;
      dest_zone: string;
      region: string;
      currency: string;
      chargeable_weight_kg: number;
      level1_raw_rate: number;
      level2_baseline_allin: number | null;
      level3_final_allin: number | null;
      sell_price: number | null;
      fuel_status: string;
      is_quotable: boolean;
      unquotable_reason: string | null;
      sheet_name?: string;
      cell_address?: string;
      excel_notes: ExcelNoteSummary[];
      warnings?: string[];
    }> = [];

    const coverageByBatch = await this.loadCoverage([...byService.values()].map((r) => r[0].batchId));
    const fxFor = await this.fxForServices(
      [...byService.values()].map((r) => r[0].batchId),
      await this.loadActiveFxRatesMap(),
    );
    for (const [svcCode, serviceRates] of byService.entries()) {
      try {
        const { rows: svcRates, tableCount: parallelTables } = newestTableOnly(serviceRates);
        const context = coverageByBatch.get(svcRates[0].batchId);
        const coverage = context
          ? quoteCoverage(context, svcRates[0].provenance.sheetName || '', { weightKg: effectiveWeightKg }, svcRates[0].dimDivisor, svcRates[0].regionCode, undefined, svcRates[0].serviceCode)
          : null;
        const res = this.engine.calculateQuote(
          {
            serviceCode: svcCode,
            region: svcRates[0].regionCode,
            countryHint: intent.country || undefined,
            weightKg: effectiveWeightKg,
            requireVat: input.requireVat ?? true,
            shipDate: targetDate,
          },
          svcRates,
          commodities,
          remoteZipcodes,
          mandatoryByPartner.get(svcRates[0].partnerId) || [],
          {
            fxRates: fxFor(svcRates[0].batchId, svcRates[0].provenance.sheetName || ''),
            blockingSheetRules: blockingByPartner.get(svcRates[0].partnerId) || [],
            preflightAssumptions: [
              ...(parallelTables > 1 ? [parallelTablesAssumption(parallelTables, svcRates[0].provenance.sheetName || '')] : []),
              ...(coverage?.assumptions ?? []),
              ...(destinationMatch(intent.country || '', svcRates[0]) === 'UNCONFIRMED'
                ? [{
                    code: 'DESTINATION_UNCONFIRMED',
                    messageVi: 'Chưa xác minh tuyến này có nhận hàng đi ' + (intent.country || '') + '. Kiểm tra trước khi báo khách.',
                    priceImpact: 'UNKNOWN' as const,
                    sourceRef: 'Sheet ' + (svcRates[0].provenance.sheetName || ''),
                  }]
                : []),
            ],
            preflightBlockReason: coverage?.blockReason ?? undefined,
          },
        );
        const costFinal = res.level3FinalAllin ?? null;
        const sellPrice =
          res.isQuotable && costFinal !== null
            ? res.currency === 'VND'
              ? addPercent(costFinal, markupPct)
              : addPercent(costFinal, markupPct, 2)
            : null;
        const sheetName = res.provenance.sheetName || '';
        const scopedNotes = (notesByPartner.get(res.partnerId) || [])
          .filter((n) => !n.source_sheet || n.source_sheet.toLowerCase() === sheetName.toLowerCase())
          .slice(0, 6);

        evaluated.push({
          partner_id: res.partnerId,
          partner_name: partnerDisplay.get(res.partnerId) || res.partnerName,
          service_code: res.serviceCode,
          service_name: res.serviceName,
          dest_zone: svcRates[0].destZone,
          region: res.region,
          currency: res.currency,
          chargeable_weight_kg: res.chargeableWeightKg,
          level1_raw_rate: res.level1RawRate,
          level2_baseline_allin: res.level2BaselineAllin ?? null,
          level3_final_allin: costFinal,
          sell_price: sellPrice,
          fuel_status: res.fuelStatus,
          is_quotable: res.isQuotable,
          unquotable_reason: res.unquotableReason || null,
          sheet_name: res.provenance.sheetName,
          cell_address: res.provenance.cellAddress,
          excel_notes: scopedNotes,
          warnings: res.assumptions
            .filter((a) => a.code !== 'VAT_COMPANY_DEFAULT_SCOPE' && a.code !== 'VAT_TRUNCATED_NEU_LAY')
            .map((a) => a.messageVi),
        });
      } catch (err) {
        // Một dịch vụ lỗi không làm hỏng cả bảng so sánh, nhưng phải để lại dấu: lựa chọn này đang bị thiếu
        this.logger.error(`Bỏ qua dịch vụ ${svcCode} khi so sánh giá: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Sort quotable cheapest first, then unquotable cheapest raw rate
    evaluated.sort(compareOptions);

    const { options: pool, goods: goodsFilter } = filterByAskedGoods(evaluated, intent.commodity_hint || input.query);

    const finalOptions = topPerCurrency(pool, intent.top_n, intent.group_by_partner);

    return {
      parsed_intent: {
        ...intent,
        effective_weight_kg: effectiveWeightKg,
        matched_zones: matchedZones,
      },
      total_candidates: pool.length,
      total_quotable: pool.filter((o) => o.is_quotable).length,
      /** Loại hàng đã dùng để lọc; null khi câu hỏi không nêu hoặc không lọc được */
      goods_filter: goodsFilter,
      /** Bảng đã duyệt "Chờ hiệu lực" phủ ngày gửi: chưa dùng để báo trước, màn phải nhắc (F232) */
      scheduled_tables: (await this.scheduledTablesFor(targetDate, null, scheduledItemWhere)).map(({ partner_name, effective_from }) => ({
        partner_name,
        effective_from,
      })),
      options: finalOptions,
    };
  }

  /**
   * Basic All-in của một bảng (chưa duyệt cũng xem được), theo mẫu báo giá đang dùng:
   * Kg | Cước gốc | PPXD | Phí khác | VAT | All-in. Chạy đúng bộ tính báo giá cho từng mức cân.
   * "Phí khác" chỉ gồm phụ phí bắt buộc đã duyệt có số tiền; phí có điều kiện (vùng xa, mặt hàng) để ở Final All-in.
   * Thiếu thông tin nào thì dòng đó ghi lý do, không ra số.
   */
  async basicAllin(batchId: string, serviceCode?: string) {
    const data = await this.loadAllinData(batchId);
    return this.allinFor(data, serviceCode && data.services.some((s) => s.service_code === serviceCode) ? serviceCode : data.services[0]?.service_code);
  }

  /** Basic All-in cho mọi dịch vụ của bảng, chỉ đọc dữ liệu một lần (biên bản: bảng nhiều dịch vụ đọc lại mỗi lần rất chậm) */
  async basicAllinAll(batchId: string) {
    const data = await this.loadAllinData(batchId);
    const out: Array<Awaited<ReturnType<QuoteService['allinFor']>>> = [];
    for (const svc of data.services) out.push(await this.allinFor(data, svc.service_code));
    return out;
  }

  private async loadAllinData(batchId: string) {
    const batch = await this.prisma.candidateBatch.findUnique({ where: { id: batchId }, select: { id: true, receiptId: true } });
    if (!batch) throw new NotFoundException('Không tìm thấy bảng giá.');
    const raw = await this.prisma.candidateItem.findMany({
      where: { batchId, ruleCheckStatus: { not: 'ERROR' } },
      include: { batch: { select: { p0HandoffId: true, versionNumber: true, receiptId: true, batchStatus: true } } },
      orderBy: [{ sourceSheetName: 'asc' }, { serviceCode: 'asc' }, { weightFrom: 'asc' }],
    });
    const services = new Map<string, { service_code: string; sheet: string; service_name: string; dest_zone: string; region: string; rows: number }>();
    for (const r of raw) {
      if (r.rateUnit === 'PER_CBM') continue;
      const s = services.get(r.serviceCode);
      if (s) s.rows += 1;
      else services.set(r.serviceCode, {
        service_code: r.serviceCode, sheet: r.sourceSheetName || '', service_name: r.serviceName || r.serviceCode,
        dest_zone: r.destZone || '', region: r.regionCode || '', rows: 1,
      });
    }
    const list = Array.from(services.values());
    const fees = await this.prisma.surchargeRule.findMany({
      where: { receiptId: batch.receiptId, ruleCategory: 'MANDATORY_FEE' },
      orderBy: [{ sourceRowIndex: 'asc' }, { commodityCode: 'asc' }],
    });
    const approved = fees.filter((f) => f.ruleStatus === 'APPROVED' || f.ruleStatus === 'ACTIVE');
    const mandatory: MandatoryFeeModel[] = approved.map((f) => ({
      partnerId: f.partnerId,
      receiptId: f.receiptId,
      serviceCode: f.serviceCode,
      ruleCategory: f.ruleCategory,
      ruleStatus: f.ruleStatus,
      combinationMode: f.combinationMode,
      commodityCode: f.commodityCode || 'FEE',
      commodityNameVi: f.commodityNameVi || f.commodityCode || 'Phụ phí bắt buộc',
      targetRegion: f.targetRegion,
      surchargeAmount: f.surchargeAmount,
      surchargeUnit: (f.surchargeUnit as MandatoryFeeModel['surchargeUnit']) || 'PER_KG',
      minSurchargeAmount: f.minSurchargeAmount ?? null,
      // Như báo giá chi tiết: phí ghi USD phải quy đổi, không được coi là VND (F294)
      currency: f.currency || 'VND',
      sourceSheetName: f.sourceSheetName || undefined,
      sourceRowIndex: f.sourceRowIndex || undefined,
      notes: f.notes || undefined,
    }));
    return { batchId, raw, services: list, fees, approved, mandatory };
  }

  private async allinFor(data: Awaited<ReturnType<QuoteService['loadAllinData']>>, selected: string | undefined) {
    const { batchId, raw, services: list, fees, approved, mandatory } = data;
    if (!selected) return { services: list, selected: null, currency: null, rows: [], fees_used: [], fees_pending: 0 };

    const today = vnToday();
    const svcRaw = raw.filter((r) => r.serviceCode === selected && r.rateUnit !== 'PER_CBM');
    const rates = await this.applyActiveFuelRules(svcRaw.map((r) => this.mapRawCandidateItem(r)), today);
    const sheet = rates[0].provenance.sheetName || '';
    const fxFor = await this.fxForServices([batchId], await this.loadActiveFxRatesMap());
    const sum = (items: Array<{ code: string; amount: number; status: string }>, test: (code: string) => boolean) =>
      items.filter((b) => test(b.code) && b.status === 'CHARGED').reduce((n, b) => n + b.amount, 0);
    const feesUsed = new Set<string>();
    const rows = rates.map((rate) => {
      // Mức cân lẻ (0,5 / 1 / 1,5…) tính đúng mức đó; khoảng (21–44, 300 trở lên) tính tại mức đầu và ghi rõ
      const band = rate.weightFrom > 0 && rate.weightTo - rate.weightFrom > 0.5;
      const weight = band ? rate.weightFrom : rate.weightTo;
      const kg = (v: number) => v.toLocaleString('vi-VN');
      const label = !band
        ? kg(weight)
        : rate.weightTo >= 9999
          ? `${kg(rate.weightFrom)} (từ ${kg(rate.weightFrom)} kg trở lên)`
          : `${kg(rate.weightFrom)} (khoảng ${kg(rate.weightFrom)}–${kg(rate.weightTo)} kg)`;
      try {
        const res = this.engine.calculateQuote(
          { serviceCode: selected, region: rate.regionCode, weightKg: weight, requireVat: true, shipDate: today },
          [rate], [], new Map(), mandatory,
          { fxRates: fxFor(batchId, sheet), isOpsConfirmedBatch: false, skipRemoteZipCheck: true, partnerHasRemoteCatalog: false },
        );
        const breakdown = res.breakdown as Array<{ code: string; labelVi: string; amount: number; status: string }>;
        for (const b of breakdown) if (b.code.startsWith('MANDATORY_') && b.status === 'CHARGED') feesUsed.add(b.labelVi);
        const vat = breakdown.find((b) => b.code === 'TAX_VAT');
        return {
          weight_label: label,
          base: res.level1RawRate,
          fuel: sum(breakdown, (c) => c === 'FUEL_SURCHARGE'),
          other: sum(breakdown, (c) => c.startsWith('MANDATORY_')),
          vat: vat && vat.status !== 'UNKNOWN' ? vat.amount : null,
          allin: res.isQuotable ? res.level3FinalAllin ?? null : null,
          lock_reason: res.isQuotable ? null : res.unquotableReason || 'Chưa tính được',
          cell: rate.provenance.cellAddress || null,
        };
      } catch (e) {
        return { weight_label: label, base: rate.baseRate, fuel: null, other: null, vat: null, allin: null,
          lock_reason: e instanceof Error ? e.message : 'Chưa tính được', cell: rate.provenance.cellAddress || null };
      }
    });
    const pending = fees.filter(
      (f) => !approved.includes(f) && f.ruleStatus !== 'HOLD' && f.ruleStatus !== 'REJECTED' &&
        (!f.sourceSheetName || f.sourceSheetName.toLowerCase() === sheet.toLowerCase()),
    ).length;
    return {
      services: list,
      selected,
      currency: rates[0].currency || 'VND',
      rows,
      fees_used: Array.from(feesUsed),
      fees_pending: pending,
    };
  }

  async listSnapshots(
    search = '',
    opts: {
      customerId?: string;
      /** null/bỏ trống = thấy mọi phiếu; có thì chỉ phiếu người này lập hoặc của các khách này */
      visibleTo?: { username: string; customerIds: string[] } | null;
      /** Cho tìm theo mã nhà cung cấp/mã dịch vụ (chỉ người xem được giá vốn) */
      matchInternalCodes?: boolean;
    } = {},
  ) {
    const and: Prisma.QuoteSnapshotWhereInput[] = [];
    if (search.trim()) {
      const q = search.trim();
      and.push({
        OR: [
          { snapshotCode: { contains: q } },
          { region: { contains: q } },
          { customerName: { contains: q } },
          ...(opts.matchInternalCodes === false ? [] : [{ serviceCode: { contains: q } }, { partnerId: { contains: q } }]),
        ],
      });
    }
    if (opts.customerId) and.push({ customerId: opts.customerId });
    if (opts.visibleTo) {
      and.push({ OR: [{ createdBy: opts.visibleTo.username }, ...(opts.visibleTo.customerIds.length ? [{ customerId: { in: opts.visibleTo.customerIds } }] : [])] });
    }

    const rows = await this.prisma.quoteSnapshot.findMany({
      where: { AND: and },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const texts = await this.serviceTexts(rows.map((r) => r.serviceCode));
    const currencies = await this.snapshotCurrencies(rows);
    const byArea = await this.areaDependentServices(rows.map((r) => r.serviceCode));

    const authors = await this.authorNames(rows.map((r) => r.createdBy));
    return rows.map((r) => ({
      ...this.snapshotView(r, currencies.get(r.snapshotCode) ?? null, texts.get(r.serviceCode) ?? [], byArea.has(r.serviceCode)),
      created_by_name: (r.createdBy && authors.get(r.createdBy)) ?? null,
    }));
  }

  /** Tên hiển thị của người lập phiếu (in "Người lập" trên phiếu); không tìm thấy thì để null. */
  private async authorNames(usernames: Array<string | null>): Promise<Map<string, string>> {
    const wanted = [...new Set(usernames.filter((u): u is string => Boolean(u)))];
    if (!wanted.length) return new Map();
    const users = await this.prisma.user.findMany({ where: { username: { in: wanted } }, select: { username: true, displayName: true } });
    return new Map(users.map((u) => [u.username, u.displayName]));
  }

  /**
   * Loại tiền của từng bản lưu. Bản mới ghi sẵn trong request_payload; bản cũ suy từ bảng giá,
   * và để null (không đoán) khi dịch vụ đó từng có hơn một loại tiền.
   */
  private async snapshotCurrencies(
    rows: Array<{ snapshotCode: string; serviceCode: string; requestPayload: string | null }>,
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const legacy: typeof rows = [];
    for (const row of rows) {
      const stored = (JSON.parse(row.requestPayload || '{}') as { quoteCurrency?: string }).quoteCurrency;
      if (stored) result.set(row.snapshotCode, stored);
      else legacy.push(row);
    }
    if (legacy.length === 0) return result;
    const items = await this.prisma.candidateItem.findMany({
      where: { serviceCode: { in: Array.from(new Set(legacy.map((r) => r.serviceCode))) } },
      distinct: ['serviceCode', 'currency'],
      select: { serviceCode: true, currency: true },
    });
    for (const row of legacy) {
      const found = new Set(items.filter((i) => i.serviceCode === row.serviceCode).map((i) => i.currency || 'VND'));
      if (found.size === 1) result.set(row.snapshotCode, [...found][0]);
    }
    return result;
  }

  /** Chữ mô tả dịch vụ trong bảng giá, dùng để nhận tên hãng và thời gian giao cho phiếu khách. */
  private async serviceTexts(codes: string[]): Promise<Map<string, string[]>> {
    const items = await this.prisma.candidateItem.findMany({
      where: { serviceCode: { in: Array.from(new Set(codes)) } },
      distinct: ['serviceCode'],
      select: { serviceCode: true, serviceName: true, carrierCode: true, destZone: true, sourceSheetName: true },
    });
    return new Map(
      items.map((i) => [i.serviceCode, [i.destZone, i.sourceSheetName, i.carrierCode, i.serviceName].filter((t): t is string => Boolean(t))]),
    );
  }

  /** Dịch vụ mà cùng sheet còn giá cho điểm đến hoặc loại hàng khác. */
  private async areaDependentServices(codes: string[]): Promise<Set<string>> {
    const services = await this.prisma.candidateItem.findMany({
      where: { serviceCode: { in: Array.from(new Set(codes)) } },
      distinct: ['serviceCode'],
      select: { serviceCode: true, batchId: true, sourceSheetName: true },
    });
    const result = new Set<string>();
    for (const service of services) {
      const zones = await this.prisma.candidateItem.findMany({
        where: { batchId: service.batchId, sourceSheetName: service.sourceSheetName },
        distinct: ['destZone'],
        select: { destZone: true },
        take: 2,
      });
      if (zones.length > 1) result.add(service.serviceCode);
    }
    return result;
  }

  async getSnapshotByCode(code: string) {
    const r = await this.prisma.quoteSnapshot.findUnique({
      where: { snapshotCode: code },
    });
    if (!r) {
      throw new NotFoundException(`Không tìm thấy báo giá mã ${code}.`);
    }
    return {
      ...this.snapshotView(
        r,
        (await this.snapshotCurrencies([r])).get(r.snapshotCode) ?? null,
        (await this.serviceTexts([r.serviceCode])).get(r.serviceCode) ?? [],
        (await this.areaDependentServices([r.serviceCode])).has(r.serviceCode),
      ),
      created_by_name: (r.createdBy && (await this.authorNames([r.createdBy])).get(r.createdBy)) ?? null,
    };
  }

  private snapshotView(
    r: SnapshotRow,
    currency: string | null,
    serviceTexts: string[],
    areaDependent: boolean,
  ) {
    const payload = JSON.parse(r.requestPayload || '{}') as Record<string, unknown> & { assumptionCodes?: string[] };
    const breakdown = JSON.parse(r.breakdownJson || '[]');
    const isPreview = r.snapshotCode.startsWith('NHAP-');
    const blocked = exportBlockReason({
      is_preview: isPreview,
      is_quotable: r.isQuotable === 1,
      breakdown,
      assumptions: (payload.assumptionCodes ?? []).map((code) => ({ code })),
    });
    return {
      id: r.id,
      snapshot_code: r.snapshotCode,
      is_preview: isPreview,
      partner_id: r.partnerId,
      service_code: r.serviceCode,
      // Tên dịch vụ như trong bảng giá (phần tử cuối của serviceTexts), để màn nội bộ không phải hiện mã
      service_name: serviceTexts.at(-1) ?? null,
      region: r.region,
      actual_weight_kg: r.actualWeightKg,
      chargeable_weight_kg: r.chargeableWeightKg,
      level1_raw_rate: r.level1RawRate,
      level2_baseline: r.level2Baseline,
      level3_final: r.level3Final,
      is_quotable: r.isQuotable === 1,
      p0_handoff_id: r.p0HandoffId,
      customer_id: r.customerId ?? null,
      customer_name: r.customerName ?? null,
      created_by: r.createdBy ?? null,
      currency,
      unquotable_reason: storedUnquotableReason(r.requestPayload),
      request_payload: payload,
      breakdown,
      export_block_reason: blocked,
      // Bị chặn thì không dựng phiếu khách, nên in bằng cách nào cũng không có nội dung gửi đi
      customer_view: blocked
        ? null
        : buildCustomerView({
            total: r.level3Final,
            breakdown,
            serviceTexts,
            areaDependent,
            // Mã đại lý và tên trong danh mục (tên người nhập thì mã đã là tên đó bỏ dấu)
            hiddenNames: [r.partnerId, PARTNER_CATALOG[r.partnerId]].filter((n): n is string => Boolean(n)),
            country: typeof payload.countryHint === 'string' ? payload.countryHint : null,
            origin: typeof payload.originLabel === 'string' ? payload.originLabel : null,
            validUntil: typeof payload.quoteValidUntil === 'string' ? payload.quoteValidUntil : null,
            extraCostsPossible: (payload.assumptionCodes ?? []).some((c) => MISSING_COST_CODES.includes(c)),
          }),
      created_at: r.createdAt,
    };
  }

  /**
   * Nơi gửi theo dòng tiêu đề của sheet (các dòng đầu sheet đã lưu trong sheet_rows),
   * dùng khi tên file / tên dịch vụ không nêu. Khoá: "receiptId|sheetName".
   */
  private async titleOrigins(sheets: Array<{ receiptId?: string | null; sheetName?: string | null }>): Promise<Map<string, Origin | null>> {
    const wanted = sheets.filter((x): x is { receiptId: string; sheetName: string } => Boolean(x.receiptId && x.sheetName));
    const out = new Map<string, Origin | null>();
    if (wanted.length === 0) return out;
    const rows = await this.prisma.sheetRow.findMany({
      where: { receiptId: { in: [...new Set(wanted.map((x) => x.receiptId))] }, rowIndex: { lte: TITLE_ROWS } },
      select: { receiptId: true, sheetName: true, cellsJson: true },
    });
    const lines = new Map<string, string[]>();
    for (const r of rows) {
      const key = `${r.receiptId}|${r.sheetName}`;
      try {
        const cells = Object.values(JSON.parse(r.cellsJson) as Record<string, unknown>).map(String);
        lines.set(key, [...(lines.get(key) ?? []), ...cells]);
      } catch {
        // Dòng lưu hỏng thì bỏ qua, không đoán nơi gửi
      }
    }
    for (const x of wanted) {
      const key = `${x.receiptId}|${x.sheetName}`;
      out.set(key, originFromTitleLines(lines.get(key) ?? []));
    }
    return out;
  }

  /** Tỷ giá cho từng dịch vụ khi so nhiều bảng: ưu tiên số ghi trên sheet của chính bảng đó. */
  private async fxForServices(
    batchIds: string[],
    base: Record<string, number>,
  ): Promise<(batchId: string, sheetName: string) => Record<string, number>> {
    const batches = await this.prisma.candidateBatch.findMany({
      where: { id: { in: [...new Set(batchIds)] } },
      select: { id: true, parserVersion: true },
    });
    const metaById = new Map(batches.map((b) => [b.id, b.parserVersion]));
    return (batchId, sheetName) => applySheetFixedFx(base, metaById.get(batchId), sheetName).rates;
  }

  /**
   * Các bảng giá có loại hàng này, ở mọi trạng thái trừ "từ chối": để lý do khóa nói đúng "bảng không có loại hàng này"
   * hay "có nhưng chưa duyệt" (So sánh giá dùng một mã loại hàng cho mọi đại lý).
   */
  private async commodityOwners(code: string | undefined, key?: string): Promise<PricingRuleScope[] | undefined> {
    if (!code || code === 'GENERAL') return undefined;
    const rows = await this.prisma.surchargeRule.findMany({
      where: { commodityCode: code, ruleCategory: { in: ['COMMODITY', 'IMPORT_SURCHARGE'] }, ruleStatus: { not: 'REJECTED' } },
      select: { partnerId: true, receiptId: true, targetRegion: true, sourceSheetName: true, tiersJson: true, commodityNameVi: true },
    });
    return rows.filter((r) => !key || goodsKey(code, r.commodityNameVi) === key).map((r) => ({
      partnerId: r.partnerId,
      receiptId: r.receiptId,
      targetRegion: r.targetRegion,
      sourceSheetName: r.sourceSheetName ?? undefined,
      tiersJson: r.tiersJson,
    }));
  }

  /** Tên loại hàng đọc từ file (bỏ nhãn "(chưa duyệt)"), để lý do bị chặn không in mã nội bộ. */
  private async commodityLabel(code: string | undefined, key?: string): Promise<string | undefined> {
    if (!code || code === 'GENERAL') return undefined;
    const rules = await this.prisma.surchargeRule.findMany({ where: { commodityCode: code }, select: { commodityNameVi: true } });
    const rule = rules.find((r) => !key || goodsKey(code, r.commodityNameVi) === key) ?? rules[0];
    const name = rule?.commodityNameVi?.replace(/\s*\(chưa duyệt\)\s*$/i, '').trim();
    return name || undefined;
  }

  private async loadActiveFxRatesMap(): Promise<Record<string, number>> {
    const rows = await this.prisma.fxRateConfig.findMany({
      where: { isActive: 1 },
    });
    const map: Record<string, number> = {};
    for (const r of rows) {
      if (r.currency && Number.isFinite(r.rateToVnd) && r.rateToVnd > 0) {
        map[r.currency.toUpperCase()] = r.rateToVnd;
      }
    }
    return map;
  }
}
