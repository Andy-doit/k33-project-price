import { filePriceAccepted } from './price-floor';
import { EXCLUDED_FEES } from './quote-coverage';
import { cheaperNextBand } from './break-weight';
import { reducedVatExpired, REDUCED_VAT_EXPIRED_REASON } from './vat-policy';
import { packageConditionBlock } from './file-limits';
import { provisionalHigherFee } from './remote-zip-duplicate';
import { NotFoundException } from '@nestjs/common';
import {
  QuoteRequestModel,
  QuoteResponseModel,
  PriceBreakdownItem,
  CandidateItemModel,
  SurchargeCommodityModel,
  RemoteZipcodeModel,
  MandatoryFeeModel,
  CalculateQuoteOptions,
  PricingRuleScope,
  QuoteAssumption,
  QuoteConfidence,
  QuoteStatus,
  MayIncurFee,
} from './models';

function mapCountryToPeakRegion(countryHint?: string, regionCode?: string): string | null {
  const combined = `${countryHint || ''} ${regionCode || ''}`.toUpperCase();
  if (/USA|UNITED STATES|MỸ|HOA KỲ|CANADA|MEXICO|BRAZIL|CHILE|COLOMBIA|CHÂU MỸ|AMERICAS/.test(combined)) {
    return 'AMERICAS';
  }
  if (/CHINA|HONG KONG|HONGKONG|TRUNG QUỐC/.test(combined)) return 'CN_HK';
  if (/AUSTRALIA|NEW ZEALAND|\bAU\b|\bNZ\b|ÚC|ĐẠI DƯƠNG|OCEANIA/.test(combined)) return 'OCEANIA';
  if (/UNITED KINGDOM|\bUK\b|FRANCE|GERMANY|ITALY|SPAIN|NETHERLANDS|POLAND|CHÂU ÂU|\bEU\b|EUROPE|ANH|ĐỨC|PHÁP/.test(combined)) {
    return 'EU';
  }
  if (/JAPAN|KOREA|SINGAPORE|THAILAND|MALAYSIA|INDONESIA|PHILIPPINES|TAIWAN|INDIA|NHẬT|HÀN|CHÂU Á|ASIA/.test(combined)) {
    return 'ASIA';
  }
  if (/UAE|SAUDI|QATAR|ISRAEL|EGYPT|TRUNG ĐÔNG|BẮC PHI|MENA/.test(combined)) return 'MENA';
  return null;
}

/** Làm tròn tiền sau khi khử sai số dấu phẩy động (1,005 × 100 = 100,4999… vẫn phải lên 1,01), cùng cách addPercent. */
function roundMoney(amount: number, currency: string): number {
  const f = currency === 'VND' ? 1 : 100;
  return Math.round(Number((amount * f).toPrecision(15))) / f;
}

function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString('vi-VN')} ${currency === 'VND' ? 'đ' : currency}`;
}

/** Phần trăm trong nhãn phiếu viết kiểu Việt (22.5 → "22,5%"), như màn hình nhân viên; chỉ đổi chữ, không đổi số dùng để tính */
function formatPct(value: number): string {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })}%`;
}

const UK_FULL_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/;

export function isUkPostcode(rawZip: string): boolean {
  const compact = rawZip.trim().toUpperCase().replace(/\s+/g, '');
  const district = rawZip.trim().toUpperCase().split(/\s+/)[0] || '';
  return UK_FULL_POSTCODE.test(compact) || /^[A-Z]{1,2}\d[A-Z\d]?$/.test(district);
}

export function buildRemoteZipLookupKeys(rawZip: string, regionCode: string): string[] {
  const trimmed = rawZip.trim().toUpperCase();
  const compact = trimmed.replace(/\s+/g, '');
  const prefix = trimmed.split(/[\s-]+/)[0] || compact;
  const keys = [compact, trimmed, prefix];
  if (regionCode === 'USA') {
    keys.push(prefix.padStart(5, '0'));
  } else if (regionCode === 'UK') {
    // Mã đầy đủ: phần cuối luôn là 3 ký tự, phần còn lại là quận. Không cắt theo độ dài cố định,
    // nếu không "BT1 4AA" sẽ khớp cả quận BT14.
    if (UK_FULL_POSTCODE.test(compact)) {
      keys.push(compact.slice(0, -3));
    }
  } else if (regionCode === 'CANADA') {
    if (compact.length >= 3) keys.push(compact.slice(0, 3));
  }
  return Array.from(new Set(keys.filter(Boolean)));
}

export function matchesRegionTarget(targetRegion: string | undefined, rateRegionCode: string): boolean {
  if (!targetRegion) return true;
  const parts = targetRegion.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (parts.length === 0 || parts.includes('ALL') || parts.includes('MULTI_ZONE')) return true;
  return parts.includes((rateRegionCode || '').toUpperCase());
}

/** Dòng "0,5kg đầu" đứng ngay trước dòng "mỗi 0,5kg tiếp theo" của cùng dịch vụ. */
function firstBandOf(step: CandidateItemModel, rates: CandidateItemModel[]): CandidateItemModel | undefined {
  const size = step.weightStep || 0.5;
  return rates.find((r) => r.rateUnit === 'PER_SHIPMENT' && Math.abs(r.weightTo + size - step.weightFrom) < 1e-9);
}

/** Dịch vụ mà file ghi rõ là không thu khoản phụ thu này. */
function exemptService(rule: PricingRuleScope, rate: CandidateItemModel): string | undefined {
  if (!rule.tiersJson?.includes('exemptServices')) return undefined;
  const name = `${rate.serviceName} ${rate.destZone}`.toUpperCase();
  const { exemptServices } = JSON.parse(rule.tiersJson) as { exemptServices?: string[] };
  return exemptServices?.find((s) => name.includes(s));
}

export function matchesPricingRuleScope(rule: PricingRuleScope, rate: CandidateItemModel): boolean {
  if (rule.partnerId && rule.partnerId !== rate.partnerId) return false;
  if (rule.receiptId && rule.receiptId !== rate.receiptId) return false;
  if (rule.tiersJson) {
    try {
      const parsed = JSON.parse(rule.tiersJson) as { transportMode?: string };
      const rateSheetUpper = (rate.provenance.sheetName || '').toUpperCase();
      const rateIsSea = /\bSEA\b|ĐƯỜNG\s*BIỂN/i.test(rateSheetUpper) || rate.rateUnit === 'PER_CBM';
      if (parsed.transportMode === 'SEA' && !rateIsSea) return false;
      if (parsed.transportMode === 'AIR' && rateIsSea) return false;
    } catch {
      // Ignore malformed tiersJson
    }
  }
  if (rule.sourceSheetName) {
    const ruleSheetLower = rule.sourceSheetName.toLowerCase();
    const rateSheetLower = (rate.provenance.sheetName || '').toLowerCase();
    if (ruleSheetLower === rateSheetLower) return true;
    // Dedicated partner-wide surcharge/commodity sheets (e.g. "Phụ Phí Xuất HQ", "BẢNG PHỤ THU NZ", "UPS - Phu Phi") apply across rate sheets
    if (/(?:ph[uụ]\s*(?:ph[ií]|thu)|surcharge|pppx|xu[aấ]t\s*hq)/i.test(ruleSheetLower.normalize('NFC'))) {
      if (/\bups\b/i.test(ruleSheetLower)) {
        return rate.carrierCode === 'UPS' || /\bups\b/i.test(rateSheetLower);
      }
      if (/\bdhl\b/i.test(ruleSheetLower)) {
        return rate.carrierCode === 'DHL' || /\bdhl\b/i.test(rateSheetLower);
      }
      if (/\bfedex\b/i.test(ruleSheetLower)) {
        return rate.carrierCode === 'FEDEX' || /\bfedex\b/i.test(rateSheetLower);
      }
      return true;
    }
    return false;
  }
  return !rule.serviceCode || rule.serviceCode === rate.serviceCode;
}

export function resolvePostalRegion(countryHint?: string, regionCode?: string): string {
  const country = (countryHint || '').trim().toUpperCase();
  if (/^(US|USA|UNITED STATES|MỸ|HOA KỲ)(?:\b|$)/.test(country)) return 'USA';
  if (/^(GB|UK|UNITED KINGDOM|ANH)(?:\b|$)/.test(country)) return 'UK';
  if (/^(CA|CANADA)(?:\b|$)/.test(country)) return 'CANADA';
  if (/^(AU|AUSTRALIA|ÚC)(?:\b|$)/.test(country)) return 'AU';
  return country || regionCode || 'UNKNOWN';
}

export class DomainPricingEngine {
  /**
   * Pure deterministic calculation of 3-level pricing per DA-CP03 + P0 Guardrails
   */
  public calculateQuote(
    req: QuoteRequestModel,
    rates: CandidateItemModel[],
    commodities: SurchargeCommodityModel[],
    remoteZipcodes: Map<string, RemoteZipcodeModel>,
    mandatoryFees: MandatoryFeeModel[] = [],
    options: CalculateQuoteOptions = {},
  ): QuoteResponseModel {
    // 1. Match rate candidate for service
    const matchingRates = rates.filter((r) => r.serviceCode === req.serviceCode);

    if (!matchingRates || matchingRates.length === 0) {
      throw new NotFoundException(`Không tìm thấy bảng cước cho dịch vụ ${req.serviceCode}`);
    }

    const kgRates = matchingRates.some((r) => r.rateUnit !== 'PER_CBM')
      ? matchingRates.filter((r) => r.rateUnit !== 'PER_CBM')
      : matchingRates;
    // Cùng mốc bắt đầu thì dòng hẹp hơn đứng trước: "COMBO 5KG" (5–5) trước ">5KG" (5–10,99), không tùy thứ tự đọc từ DB
    kgRates.sort((a, b) => a.weightFrom - b.weightFrom || a.weightTo - b.weightTo);

    const baseRateRow = kgRates[0];
    const rateCurrency = baseRateRow?.currency || 'VND';
    const baseConfFromFile = (fn?: string): QuoteConfidence => {
      if (options.isOpsConfirmedBatch) return 'OPS_CONFIRMED';
      if (fn && /\[CONF:INFERRED_AI\]/.test(fn)) return 'INFERRED_AI';
      return 'FROM_FILE';
    };

    const assumptions: QuoteAssumption[] = [...(options.preflightAssumptions || [])];
    const mayIncur: MayIncurFee[] = [...(options.conditionalMayIncur || [])];

    // Calculate DIM weight if dimensions are provided
    const defaultDivisor = baseRateRow?.dimDivisor || 5000;
    let dimWeightKg: number | undefined = undefined;
    if (req.lengthCm && req.widthCm && req.heightCm) {
      // Kích thước nhập cho MỖI kiện, còn weightKg là tổng cân: thể tích phải nhân theo số kiện
      const pieces = req.packageCount && req.packageCount > 1 ? req.packageCount : 1;
      // Làm tròn LÊN 0,01 kg (bỏ sai số dấu phẩy động): 20,002 kg phải sang nấc 20,5 kg như hãng tính,
      // làm tròn gần nhất về 20,00 kg thì bị tính thiếu một nấc (F295)
      dimWeightKg = Math.ceil(((req.lengthCm * req.widthCm * req.heightCm * pieces) / defaultDivisor) * 100 - 1e-9) / 100;
      // Hệ số đọc từ chữ trong file: luôn nói ra con số đang dùng để người báo giá đối chiếu
      assumptions.push({
        code: 'DIM_DIVISOR_UNVERIFIED',
        messageVi: `Cân quy đổi đang chia ${defaultDivisor} (${defaultDivisor === 5000 ? 'file có thể không ghi rõ, 5000 là mức mặc định' : 'đọc từ file'}). Hãy đối chiếu với file gốc trước khi gửi khách.`,
        priceImpact: 'UNKNOWN',
        sourceRef: `Sheet ${baseRateRow?.provenance.sheetName || ''}`,
      });
    }

    const weightAndDim = Math.max(req.weightKg, dimWeightKg || 0);
    let selectedRate: CandidateItemModel | undefined;
    let chargeableWeightKg = weightAndDim;
    for (const candidate of kgRates) {
      const billable = Math.max(weightAndDim, candidate.minBillableWeight || 0);
      const step = candidate.weightStep && candidate.weightStep > 0 ? candidate.weightStep : 0.5;
      // Dòng cộng dồn chỉ dùng được khi có giá phần đầu đi kèm
      if (candidate.rateUnit === 'PER_STEP' && !firstBandOf(candidate, kgRates)) continue;
      const rounded = candidate.rateUnit === 'PER_KG' || candidate.rateUnit === 'PER_STEP'
        ? Math.round(Math.ceil(billable / step) * step * 100) / 100
        : billable;
      if (rounded > candidate.weightTo) continue;
      if ((candidate.rateUnit === 'PER_KG' || candidate.rateUnit === 'PER_STEP') && rounded < candidate.weightFrom) continue;
      selectedRate = candidate;
      // Dòng giá trọn một mốc cân ("19,5 kg", "20 kg"): hàng 19,6 kg được tính là 20 kg, cân tính cước là mốc đó
      chargeableWeightKg =
        candidate.rateUnit === 'PER_SHIPMENT' && candidate.weightFrom === candidate.weightTo && candidate.weightTo > rounded
          ? candidate.weightTo
          : rounded;
      break;
    }

    // Weight-gap / Out-of-range structured BLOCKED guard (never HTTP 404 crash or silent 20.5kg -> 21kg rounding)
    if (!selectedRate) {
      const gapLower = [...kgRates].reverse().find((r) => weightAndDim > r.weightTo);
      const gapUpper = kgRates.find((r) => weightAndDim < r.weightFrom);
      const reasonMsg =
        gapLower && gapUpper
          ? `Mức cân ${weightAndDim}kg rơi vào khoảng hở trên bảng giá (${gapLower.weightTo}kg – ${gapUpper.weightFrom}kg) của sheet "${baseRateRow.provenance.sheetName || ''}". Không tự làm tròn lên ${gapUpper.weightFrom}kg — cần hỏi lại nhà cung cấp quy tắc làm tròn.`
          : (() => {
              const lo = kgRates.reduce((m, r) => Math.min(m, r.weightFrom), Infinity);
              const hi = kgRates.reduce((m, r) => Math.max(m, r.weightTo), 0);
              const range = Number.isFinite(lo)
                ? ` Dịch vụ này chỉ có giá từ ${lo}kg đến ${hi >= 9999 ? 'không giới hạn' : hi + 'kg'} — hãy chọn dịch vụ khác hoặc đổi cân nặng.`
                : '';
              return `Mức cân ${weightAndDim}kg nằm ngoài phạm vi bảng cước "${baseRateRow.provenance.sheetName || req.serviceCode}" (${baseRateRow.destZone}).${range}`;
            })();
      return {
        partnerId: baseRateRow.partnerId,
        partnerName: baseRateRow.partnerId,
        serviceCode: req.serviceCode,
        serviceName: baseRateRow.serviceName,
        region: baseRateRow.regionCode,
        currency: rateCurrency,
        weightKg: req.weightKg,
        dimWeightKg,
        chargeableWeightKg: weightAndDim,
        level1RawRate: 0,
        fuelStatus: baseRateRow.fuelStatus,
        quoteStatus: 'BLOCKED',
        confidence: baseConfFromFile(baseRateRow.provenance.footnote),
        isQuotable: false,
        unquotableReason: reasonMsg,
        assumptions: [
          ...assumptions,
          {
            code: 'WEIGHT_GAP_BLOCKED',
            messageVi: reasonMsg,
            priceImpact: 'UNKNOWN',
            sourceRef: `Sheet ${baseRateRow.provenance.sheetName || ''}`,
          },
        ],
        mayIncur,
        breakdown: [
          {
            code: 'WEIGHT_GAP',
            labelVi: `Khoảng hở cân nặng (${weightAndDim}kg)`,
            amount: 0,
            status: 'UNKNOWN',
            confidence: 'FROM_FILE',
            sourceRef: `Sheet ${baseRateRow.provenance.sheetName || ''}`,
            notes: reasonMsg,
          },
        ],
        provenance: baseRateRow.provenance,
      };
    }

    // Cân nặng đúng mốc chung của hai mức khác giá ("đến 3kg" và "từ 3kg"): file không nói thuộc mức nào, không tự chọn
    const sharedBoundary = kgRates.find(
      (r) =>
        r !== selectedRate &&
        r.rateUnit === selectedRate!.rateUnit &&
        r.baseRate !== selectedRate!.baseRate &&
        chargeableWeightKg >= r.weightFrom &&
        chargeableWeightKg <= r.weightTo,
    );
    if (sharedBoundary) {
      assumptions.push({
        code: 'WEIGHT_BOUNDARY_AMBIGUOUS',
        messageVi: `Cân nặng ${chargeableWeightKg}kg đúng mốc giữa hai mức giá (${selectedRate.weightFrom}–${selectedRate.weightTo}kg và ${sharedBoundary.weightFrom}–${sharedBoundary.weightTo}kg) mà file không nói thuộc mức nào. Đang lấy mức ${selectedRate.weightFrom}–${selectedRate.weightTo}kg; hãy hỏi nhà cung cấp trước khi gửi khách.`,
        priceImpact: 'UNKNOWN',
        sourceRef: `Sheet ${selectedRate.provenance.sheetName || ''}`,
      });
    }

    const effectiveMinWeight = selectedRate.minBillableWeight || 0;
    const rateFootnote = selectedRate.provenance.footnote || '';
    const rateConfidence = baseConfFromFile(rateFootnote);
    const provPrefix = selectedRate.provenance.cellAddress
      ? `Ô ${selectedRate.provenance.cellAddress} (${selectedRate.provenance.sheetName || 'Bảng cước'})`
      : `Nguồn: ${selectedRate.provenance.type}`;

    // 2. Level 1: Raw Rate + Local Price Drop Floor (AIR EU F36) + Tier Cliff check (20->21kg)
    const isPerKg = selectedRate.rateUnit === 'PER_KG';
    const stepFirst = selectedRate.rateUnit === 'PER_STEP' ? firstBandOf(selectedRate, kgRates) : undefined;
    const stepCount = stepFirst
      ? Math.round((chargeableWeightKg - stepFirst.weightTo) / (selectedRate.weightStep || 0.5))
      : 0;
    let level1Raw = isPerKg
      ? roundMoney(selectedRate.baseRate * chargeableWeightKg, rateCurrency)
      : roundMoney((stepFirst?.baseRate ?? 0) + selectedRate.baseRate * (stepFirst ? stepCount : 1), rateCurrency);

    const floorMatch = rateFootnote.match(/\[PRICE_FLOOR:(\d+(?:\.\d+)?)\|PREV:([A-Z0-9]+)\]/);
    const parsedFloorRate = floorMatch ? parseFloat(floorMatch[1]) : 0;
    let priceFloorAppliedNote = '';
    if (stepFirst) {
      // Giá cộng dồn từ hai ô: không áp sàn hay so bậc cân
    } else if (!isPerKg && filePriceAccepted(rateFootnote)) {
      // Ops đã xác nhận ô rẻ hơn mốc nhẹ là đúng như file: dùng đúng giá file
    } else if (!isPerKg) {
      const lowerBandMax = kgRates
        .filter((r) => r.rateUnit === 'PER_SHIPMENT' && r.weightTo < selectedRate!.weightTo)
        .reduce((mx, r) => Math.max(mx, r.baseRate), 0);
      const effectiveFloor = Math.max(selectedRate.baseRate, lowerBandMax, parsedFloorRate);
      if (effectiveFloor > selectedRate.baseRate) {
        level1Raw = roundMoney(effectiveFloor, rateCurrency);
        priceFloorAppliedNote = ` · Nghi lỗi nhập liệu (${formatMoney(selectedRate.baseRate, rateCurrency)} < mốc nhẹ hơn) → Tạm áp sàn ${formatMoney(effectiveFloor, rateCurrency)}`;
        assumptions.push({
          code: 'PRICE_DROP_FLOOR',
          messageVi: `Cước ô ${selectedRate.provenance.cellAddress} (${formatMoney(selectedRate.baseRate, rateCurrency)}) thấp hơn mốc cân nhẹ hơn — tạm áp sàn ${formatMoney(effectiveFloor, rateCurrency)} và chờ Ops xác nhận.`,
          priceImpact: 'RAISES',
          sourceRef: provPrefix,
        });
      }
    } else {
      // Check Tier Cliff (e.g. 20kg PER_SHIPMENT vs 21kg+ PER_KG)
      const lowerShipmentBands = kgRates.filter(
        (r) => r.rateUnit === 'PER_SHIPMENT' && r.weightTo < selectedRate!.weightFrom,
      );
      const prevMaxBand = lowerShipmentBands.reduce<CandidateItemModel | null>(
        (best, r) => (!best || r.baseRate > best.baseRate ? r : best),
        null,
      );
      if (prevMaxBand && prevMaxBand.baseRate > level1Raw) {
        if (req.cliffPolicy === 'FLOOR_AT_PREV_BAND') {
          const oldVal = level1Raw;
          level1Raw = roundMoney(prevMaxBand.baseRate, rateCurrency);
          priceFloorAppliedNote = ` · Áp chính sách FLOOR_AT_PREV_BAND (${formatMoney(oldVal, rateCurrency)} → ${formatMoney(level1Raw, rateCurrency)})`;
          assumptions.push({
            code: 'TIER_CLIFF_FLOOR',
            messageVi: `Cấu hình FLOOR_AT_PREV_BAND: nâng cước tối thiểu bằng mốc ${prevMaxBand.weightTo}kg (${formatMoney(level1Raw, rateCurrency)}).`,
            priceImpact: 'RAISES',
            sourceRef: provPrefix,
          });
        } else {
          assumptions.push({
            code: 'TIER_CLIFF_LITERAL',
            messageVi: `Nặng hơn nhưng rẻ hơn (cliff bậc cân): cước ${chargeableWeightKg}kg = ${formatMoney(level1Raw, rateCurrency)} < cước mốc ${prevMaxBand.weightTo}kg (${formatMoney(prevMaxBand.baseRate, rateCurrency)}). Đang tính đúng theo bảng công bố (LITERAL).`,
            priceImpact: 'NEUTRAL',
            sourceRef: provPrefix,
          });
        }
      }
    }

    // Nặng hơn mà rẻ hơn: chỉ gợi ý con số, không tự đổi giá
    const breakHint = cheaperNextBand(selectedRate, chargeableWeightKg, level1Raw, kgRates);
    if (breakHint) {
      assumptions.push({
        code: 'BREAK_WEIGHT_CHEAPER',
        messageVi: `Tính theo ${breakHint.weightKg} kg (nấc ${breakHint.rate.weightFrom}–${breakHint.rate.weightTo} kg) thì cước gốc rẻ hơn: ${formatMoney(roundMoney(breakHint.rawAmount, rateCurrency), rateCurrency)} so với ${formatMoney(level1Raw, rateCurrency)}. Giá trên vẫn theo đúng nấc của file; hỏi đại lý có tính theo nấc trên không trước khi báo giá thấp hơn.`,
        priceImpact: 'LOWERS',
        sourceRef: provPrefix,
      });
    }

    const breakdown: PriceBreakdownItem[] = [];
    const minWeightNote =
      effectiveMinWeight > 0 && weightAndDim < effectiveMinWeight
        ? ` · Áp cân tối thiểu Min ${effectiveMinWeight}kg`
        : '';

    breakdown.push({
      code: 'BASE_FREIGHT',
      labelVi: stepFirst
        ? `Cước cơ bản (${formatMoney(stepFirst.baseRate, rateCurrency)} cho ${stepFirst.weightTo}kg đầu + ${stepCount} × ${formatMoney(selectedRate.baseRate, rateCurrency)} mỗi ${selectedRate.weightStep || 0.5}kg tiếp theo)`
        : isPerKg
        ? `Cước cơ bản (${formatMoney(selectedRate.baseRate, rateCurrency)}/kg × ${chargeableWeightKg}kg)`
        : `Cước cơ bản theo mốc cân (đến ${selectedRate.weightTo}kg)`,
      amount: level1Raw,
      status: 'CHARGED',
      confidence: rateConfidence,
      sourceRef: provPrefix,
      notes: `${provPrefix}${minWeightNote}${priceFloorAppliedNote}`,
    });

    // 3. Level 2: Baseline ALL-IN
    let level2Baseline: number | undefined = undefined;
    let isQuotable = true;
    let unquotableReason: string | undefined = undefined;

    const setLockReason = (reason: string) => {
      isQuotable = false;
      if (!unquotableReason) {
        unquotableReason = reason;
      }
    };

    if (rateCurrency === 'UNKNOWN') {
      setLockReason(
        `Bảng giá "${selectedRate.provenance.sheetName || req.serviceCode}" thiếu đơn vị tiền tệ gốc (có thể là USD nhưng không ghi ký hiệu $). Bị chặn để không báo nhầm thành VND.`,
      );
    }

    const fuelSrcM = rateFootnote.match(/\[FUEL_SRC:([^\]]+)\]/);
    const fuelSrcRef = fuelSrcM ? fuelSrcM[1] : `Sheet ${selectedRate.provenance.sheetName || ''}`;

    if (selectedRate.fuelStatus === 'INCLUDED') {
      level2Baseline = level1Raw;
      breakdown.push({
        code: 'FUEL_SURCHARGE',
        labelVi: 'Phụ phí nhiên liệu xăng dầu (PPXD)',
        amount: 0,
        status: 'INCLUDED',
        confidence: rateConfidence,
        sourceRef: fuelSrcRef,
        notes: 'Đã bao gồm trọn gói trong giá chuyên tuyến',
      });
    } else if (selectedRate.fuelStatus === 'EXCL') {
      if (selectedRate.fuelRatePercent && selectedRate.fuelRatePercent > 0) {
        const fuelFee = roundMoney(level1Raw * (selectedRate.fuelRatePercent / 100), rateCurrency);
        level2Baseline = roundMoney(level1Raw + fuelFee, rateCurrency);
        breakdown.push({
          code: 'FUEL_SURCHARGE',
          labelVi: `Phụ phí nhiên liệu xăng dầu (PPXD ${formatPct(selectedRate.fuelRatePercent)})`,
          amount: fuelFee,
          status: 'CHARGED',
          confidence: rateConfidence,
          sourceRef: fuelSrcRef,
          notes: `Tính ${formatPct(selectedRate.fuelRatePercent)} trên cước cơ bản`,
        });
      } else {
        setLockReason(
          'Bảng giá tách riêng PPXD (EXCL) nhưng chưa có tỷ lệ % PPXD. Hệ thống tạm khóa tự động để tránh báo thiếu giá.',
        );
        breakdown.push({
          code: 'FUEL_SURCHARGE',
          labelVi: 'Phụ phí nhiên liệu xăng dầu (PPXD)',
          amount: 0,
          status: 'UNKNOWN',
          confidence: rateConfidence,
          sourceRef: fuelSrcRef,
          notes: 'CẢNH BÁO: Bảng giá ghi chưa gồm PPXD nhưng không nêu % cụ thể',
        });
      }
    } else {
      // UNKNOWN != 0: chưa biết PPXD thì không được đoán "đã gồm", chỉ được khóa
      level2Baseline = level1Raw;
      setLockReason('Chưa rõ phụ phí nhiên liệu (PPXD) của bảng giá này. Hệ thống tạm khóa báo giá cho đến khi có xác nhận.');
      breakdown.push({
        code: 'FUEL_SURCHARGE',
        labelVi: 'Phụ phí nhiên liệu xăng dầu (PPXD)',
        amount: 0,
        status: 'UNKNOWN',
        confidence: rateConfidence,
        sourceRef: fuelSrcRef,
        notes: 'Chưa rõ PPXD đã gồm hay thu thêm',
      });
    }

    // 4. Level 3: Final Shipment ALL-IN (strict partner scoping + P0 gates)
    let currentTotal = level2Baseline !== undefined ? level2Baseline : level1Raw;
    let level3Final: number | undefined = undefined;

    if (options.preflightBlockReason) {
      setLockReason(options.preflightBlockReason);
    }
    if (!(baseRateRow.baseRate > 0)) {
      setLockReason('Giá gốc của mức cân này đang bằng 0. Kiểm tra lại file của nhà cung cấp rồi sửa giá.');
    }
    const packageBlock = packageConditionBlock(baseRateRow.destZone || '', req.weightKg, req.packageCount);
    if (packageBlock) setLockReason(packageBlock);

    const addFixedVndFee = (
      code: string,
      labelVi: string,
      rawFee: number,
      notes: string | undefined,
      conf: QuoteConfidence = 'FROM_FILE',
      srcRef?: string,
    ) => {
      if (rateCurrency !== 'VND') {
        const rateFx = options?.fxRates?.[rateCurrency];
        if (rateFx && rateFx > 0) {
          const converted = roundMoney(rawFee / rateFx, rateCurrency);
          currentTotal = roundMoney(currentTotal + converted, rateCurrency);
          breakdown.push({
            code,
            labelVi,
            amount: converted,
            status: 'CHARGED',
            confidence: conf,
            sourceRef: srcRef,
            notes: `${notes ? `${notes} · ` : ''}Quy đổi ${rawFee.toLocaleString('vi-VN')} đ ÷ ${rateFx.toLocaleString('vi-VN')} = ${formatMoney(converted, rateCurrency)}`,
          });
          return;
        }
        setLockReason(
          `Đơn giá gốc dùng ngoại tệ (${rateCurrency}) trong khi phụ phí "${labelVi}" tính bằng VND và chưa có tỷ giá FX được duyệt.`,
        );
        breakdown.push({
          code,
          labelVi,
          amount: 0,
          status: 'UNKNOWN',
          confidence: conf,
          sourceRef: srcRef,
          notes: `Chưa quy đổi ${rawFee.toLocaleString('vi-VN')} VND sang ${rateCurrency} (chưa có tỷ giá FX)`,
        });
        return;
      }
      currentTotal += rawFee;
      breakdown.push({
        code,
        labelVi,
        amount: rawFee,
        status: 'CHARGED',
        confidence: conf,
        sourceRef: srcRef,
        notes,
      });
    };

    // Blocking HOLD / NEED_REVIEW / UNSUPPORTED_RULE rules scoped to this sheet
    const activeBlocks = (options.blockingSheetRules || []).filter(
      (b) => matchesPricingRuleScope(b, selectedRate!) &&
        matchesRegionTarget(b.targetRegion, selectedRate!.regionCode),
    );
    const notCharged = activeBlocks.filter((b) => b.ruleCategory === 'UNSUPPORTED_RULE');
    if (notCharged.length > 0) {
      // File ghi khoản "chưa gồm" mà hệ thống chưa tính được: vẫn ra cước cơ bản để so sánh, nhưng không được gửi khách như giá trọn gói.
      const names = [...new Set(notCharged.map((b) => b.commodityNameVi.slice(0, 90)))].slice(0, 3).join('; ');
      assumptions.push({
        code: 'MANDATORY_FEE_NOT_CHARGED',
        messageVi: `File ghi khoản chưa gồm trong giá (${names}). Giá này chưa có khoản đó nên chỉ để tham khảo, chưa gửi khách được.`,
        priceImpact: 'RAISES',
        sourceRef: notCharged[0].sourceSheetName ? `Sheet ${notCharged[0].sourceSheetName}` : undefined,
      });
    }
    for (const blk of activeBlocks) {
      // Khoản UNSUPPORTED đã thành giả định phía trên; các loại còn lại vẫn khóa giá
      if (blk.ruleCategory !== 'UNSUPPORTED_RULE') {
        setLockReason(
          `Sheet có thành phần/công thức chưa được duyệt (${blk.commodityNameVi}): cần Ops xác minh trước khi báo giá All-in.`,
        );
      }
      breakdown.push({
        code: `BLOCK_${blk.ruleCategory}`,
        labelVi: `${blk.commodityNameVi.replace(/^[^\p{L}]+/u, '')} (${blk.ruleCategory === 'UNSUPPORTED_RULE' ? 'chưa cộng' : 'cần xác minh'})`,
        amount: 0,
        status: 'UNKNOWN',
        confidence: 'FROM_FILE',
        sourceRef: blk.sourceSheetName ? `Sheet ${blk.sourceSheetName}` : undefined,
        notes: blk.notes || `Chưa hỗ trợ tự động / Đang giữ lại kiểm tra (${blk.ruleCategory})`,
      });
    }

    // Add Commodity Surcharge — STRICT partner match + transport/region scope (never fallback cross-partner)
    if (req.commodityCode && req.commodityCode !== 'GENERAL') {
      const partnerComs = commodities.filter(
        (c) =>
          c.partnerId === selectedRate!.partnerId &&
          c.commodityCode === req.commodityCode &&
          matchesPricingRuleScope(c, selectedRate!) &&
          matchesRegionTarget(c.targetRegion, selectedRate!.regionCode),
      );
      const matchedCom = partnerComs.length === 1 ? partnerComs[0] : undefined;

      const exempt = matchedCom ? exemptService(matchedCom, selectedRate) : undefined;
      if (matchedCom && exempt) {
        breakdown.push({
          code: `SURCHARGE_${matchedCom.commodityCode}`,
          labelVi: `Phụ thu mặt hàng: ${matchedCom.commodityNameVi}`,
          amount: 0,
          status: 'INCLUDED',
          confidence: 'FROM_FILE',
          sourceRef: `Sheet ${matchedCom.sourceSheetName || ''}`,
          notes: `File ghi ${exempt} không phụ thu thêm phí HQ, an ninh`,
        });
      } else if (matchedCom) {
        const comCurrency = matchedCom.currency || 'VND';
        const comSourceRef = matchedCom.sourceSheetName
          ? `Sheet ${matchedCom.sourceSheetName}`
          : 'Phụ Phí Xuất HQ';
        let fee = matchedCom.surchargeAmount;
        let tierNote = '';
        let commodityBlocked = false;
        let handledCompositeUnit = false;

        if (matchedCom.surchargeUnit === 'MANUAL_CHECK_CASE') {
          commodityBlocked = true;
          setLockReason(
            `Mặt hàng "${matchedCom.commodityNameVi}" không có một mức phí cố định trong file (check case, nhiều mức hoặc theo điều kiện) — cần báo giá thủ công (BLOCKED).`,
          );
          breakdown.push({
            code: `SURCHARGE_${matchedCom.commodityCode}`,
            labelVi: `Phụ thu mặt hàng: ${matchedCom.commodityNameVi}`,
            amount: 0,
            status: 'UNKNOWN',
            confidence: 'FROM_FILE',
            sourceRef: comSourceRef,
            notes: matchedCom.notes || 'Chưa có mức phí cố định — chuyển báo giá thủ công',
          });
        }

        if (!commodityBlocked && matchedCom.tiersJson) {
          try {
            const parsedTiers = JSON.parse(matchedCom.tiersJson) as {
              weightTiers?: Array<{
                minKg: number;
                maxKg: number;
                inclusiveMin?: boolean;
                inclusiveMax?: boolean;
                amount: number;
              }>;
              itemTiers?: Array<{
                minCount: number;
                maxCount: number;
                inclusiveMin?: boolean;
                inclusiveMax?: boolean;
                amount: number;
              }>;
              boundaryGapValues?: number[];
              requiresItemCount?: boolean;
              manualCheckRequired?: boolean;
              weightBasis?: string;
              rangeMin?: number;
              rangeMax?: number;
              rangeUpperFallback?: boolean;
              extraPerPiece?: { amount: number; unitLabel: string };
            };

            if (parsedTiers.manualCheckRequired) {
              commodityBlocked = true;
              setLockReason(
                `Mặt hàng "${matchedCom.commodityNameVi}" yêu cầu Check Case thủ công — không tự cộng phụ phí.`,
              );
              breakdown.push({
                code: `SURCHARGE_${matchedCom.commodityCode}`,
                labelVi: `Phụ thu mặt hàng: ${matchedCom.commodityNameVi}`,
                amount: 0,
                status: 'UNKNOWN',
                confidence: 'FROM_FILE',
                sourceRef: comSourceRef,
                notes: matchedCom.notes || 'Check Case — cần báo giá thủ công',
              });
            }

            if (!commodityBlocked && (parsedTiers.requiresItemCount || matchedCom.surchargeUnit === 'PER_ITEM')) {
              if (!req.itemCount || req.itemCount <= 0) {
                commodityBlocked = true;
                setLockReason(
                  `Mặt hàng "${matchedCom.commodityNameVi}" tính phụ thu theo số món / chai / cái: nhập số lượng ở ô "Số lượng món / chai / cái" để tính giá.`,
                );
                breakdown.push({
                  code: `SURCHARGE_${matchedCom.commodityCode}`,
                  labelVi: `Phụ thu mặt hàng: ${matchedCom.commodityNameVi}`,
                  amount: 0,
                  status: 'UNKNOWN',
                  confidence: 'FROM_FILE',
                  sourceRef: comSourceRef,
                  notes: 'Thiếu số lượng món / chai / cái — phần cước vận chuyển vẫn hiển thị ở trên',
                });
              }
            }

            if (!commodityBlocked && Array.isArray(parsedTiers.itemTiers) && parsedTiers.itemTiers.length > 0 && req.itemCount && req.itemCount > 0) {
              const cnt = req.itemCount;
              const sortedItemTiers = [...parsedTiers.itemTiers].sort((a, b) => a.minCount - b.minCount);
              const exactMatch = sortedItemTiers.find((t) => {
                const okMin = t.inclusiveMin === false ? cnt > t.minCount : cnt >= t.minCount;
                const okMax = t.inclusiveMax === false ? cnt < t.maxCount : cnt <= t.maxCount;
                return okMin && okMax;
              });
              if (exactMatch) {
                fee = exactMatch.amount;
                handledCompositeUnit = true;
                tierNote += ` [Áp nấc ${cnt} món: ${formatMoney(fee, comCurrency)}]`;
              } else {
                // Exact gap (e.g. Pin = 5 món between "<5" and ">5"): pick safe upper tier with explicit assumption
                const upperTier =
                  sortedItemTiers.find((t) => cnt <= t.minCount) || sortedItemTiers[sortedItemTiers.length - 1];
                fee = upperTier.amount;
                handledCompositeUnit = true;
                tierNote += ` [Khe hở đúng ${cnt} món (<5 / >5) → Tạm áp mức trên: ${formatMoney(fee, comCurrency)}]`;
                assumptions.push({
                  code: `SURCHARGE_ITEM_BOUNDARY_${cnt}`,
                  messageVi: `Phụ phí "${matchedCom.commodityNameVi}" hở ở đúng ${cnt} món (<5 và >5 món) — tạm áp mức trên ${formatMoney(fee, comCurrency)}; chờ nhà cung cấp xác nhận.`,
                  priceImpact: 'RAISES',
                  sourceRef: comSourceRef,
                });
              }
            }

            if (!commodityBlocked && parsedTiers.extraPerPiece && parsedTiers.extraPerPiece.amount > 0 && req.itemCount && req.itemCount > 0) {
              const basePkg = matchedCom.surchargeAmount;
              const extraTotal = parsedTiers.extraPerPiece.amount * req.itemCount;
              fee = basePkg + extraTotal;
              handledCompositeUnit = true;
              tierNote += ` [Công thức ${formatMoney(basePkg, comCurrency)}/kiện + ${formatMoney(parsedTiers.extraPerPiece.amount, comCurrency)} × ${req.itemCount} ${parsedTiers.extraPerPiece.unitLabel}]`;
            }

            if (!commodityBlocked && Array.isArray(parsedTiers.weightTiers) && parsedTiers.weightTiers.length > 0) {
              const wCheck = req.weightKg;
              const sortedTiers = [...parsedTiers.weightTiers].sort((a, b) => a.minKg - b.minKg);
              const exactTier = sortedTiers.find((t) => {
                const okMin = t.inclusiveMin === false ? wCheck > t.minKg : wCheck >= t.minKg;
                const okMax = t.inclusiveMax === false ? wCheck < t.maxKg : wCheck <= t.maxKg;
                return okMin && okMax;
              });
              const isGapVal =
                Array.isArray(parsedTiers.boundaryGapValues) && parsedTiers.boundaryGapValues.includes(wCheck);
              const matchedTier =
                exactTier ||
                sortedTiers.find((t) => wCheck <= t.minKg) ||
                sortedTiers[sortedTiers.length - 1];

              if (matchedTier && matchedTier.amount > 0) {
                fee = matchedTier.amount;
                const rangeStr =
                  matchedTier.maxKg >= 999999
                    ? `>${matchedTier.minKg}kg`
                    : `${matchedTier.minKg}-${matchedTier.maxKg}kg`;
                tierNote += ` [Áp nấc cân ${rangeStr}: ${formatMoney(fee, comCurrency)}]`;
                if (!exactTier || isGapVal) {
                  const nextHigher = sortedTiers.find((t) => t.minKg >= wCheck);
                  if (!exactTier && nextHigher) fee = nextHigher.amount;
                  assumptions.push({
                    code: `SURCHARGE_WEIGHT_BOUNDARY_${wCheck}KG`,
                    messageVi: !exactTier
                      ? `Mốc đúng ${wCheck}kg rơi vào khe hở ("<${wCheck}kg" và ">${wCheck}kg"), chưa rõ tính theo cân kiện hay cân lô — tạm áp mức ${formatMoney(fee, comCurrency)}.`
                      : `Mốc đúng ${wCheck}kg sát ranh giới (">5–20kg" vs ">20kg"), chưa rõ tính theo cân kiện hay cân lô — tạm áp ${formatMoney(fee, comCurrency)}.`,
                    priceImpact: !exactTier ? 'RAISES' : 'NEUTRAL',
                    sourceRef: comSourceRef,
                  });
                }
              }
            }

            if (!commodityBlocked && parsedTiers.rangeMin && parsedTiers.rangeMax) {
              // Rule P0 #4: Range without size mapping uses safe upper bound + assumption (never silent minimum)
              fee = parsedTiers.rangeMax;
              handledCompositeUnit = true;
              tierNote += ` [Khoảng giá ${formatMoney(parsedTiers.rangeMin, comCurrency)} – ${formatMoney(parsedTiers.rangeMax, comCurrency)} → Tạm dùng cận trên ${formatMoney(fee, comCurrency)}]`;
              assumptions.push({
                code: 'SURCHARGE_RANGE_UPPER_BOUND',
                messageVi: `Phụ thu "${matchedCom.commodityNameVi}" có khoảng giá ${formatMoney(parsedTiers.rangeMin, comCurrency)}–${formatMoney(parsedTiers.rangeMax, comCurrency)} chưa rõ quy tắc kích thước; tạm dùng cận trên (${formatMoney(fee, comCurrency)}).`,
                priceImpact: 'RAISES',
                sourceRef: comSourceRef,
              });
            }

            if (!commodityBlocked && parsedTiers.weightBasis === 'TOTAL_SHIPMENT_WEIGHT' && matchedCom.surchargeUnit === 'PER_KG') {
              tierNote += ` [Tính trên toàn bộ cân cước lô hàng: ${chargeableWeightKg}kg]`;
            }
          } catch {
            // Ignore malformed tiersJson
          }
        }

        if (!commodityBlocked) {
          if (!handledCompositeUnit && matchedCom.surchargeUnit === 'PER_KG') {
            fee = roundMoney(fee * chargeableWeightKg, comCurrency);
          } else if (!handledCompositeUnit && matchedCom.surchargeUnit === 'PER_ITEM') {
            if (!req.itemCount || req.itemCount <= 0) {
              commodityBlocked = true;
              setLockReason(
                `Mặt hàng "${matchedCom.commodityNameVi}" tính phụ thu theo số món / chai / cái: nhập số lượng ở ô "Số lượng món / chai / cái" để tính giá.`,
              );
            } else {
              fee = roundMoney(fee * req.itemCount, comCurrency);
              tierNote += ` [${req.itemCount} cái/món]`;
            }
          } else if (!handledCompositeUnit && matchedCom.surchargeUnit === 'PER_PACKAGE') {
            // Như phí bắt buộc theo kiện: nhân số kiện; chưa nhập thì tính 1 kiện và ghi rõ
            const pieces = req.packageCount && req.packageCount > 0 ? req.packageCount : 1;
            if (!(req.packageCount && req.packageCount > 0)) {
              assumptions.push({
                code: 'PACKAGE_COUNT_ASSUMED',
                messageVi: `Phụ thu "${matchedCom.commodityNameVi}" tính theo kiện; chưa nhập số kiện nên mới tính 1 kiện.`,
                priceImpact: 'RAISES',
                sourceRef: comSourceRef,
              });
            }
            fee = roundMoney(fee * pieces, comCurrency);
            tierNote += ` [${pieces} kiện]`;
          }
        }

        if (!commodityBlocked) {
          let minNoteSuffix = '';
          if (matchedCom.minSurchargeAmount && matchedCom.minSurchargeAmount > 0 && fee < matchedCom.minSurchargeAmount) {
            fee = matchedCom.minSurchargeAmount;
            minNoteSuffix = ` (Áp mức tối thiểu ${formatMoney(matchedCom.minSurchargeAmount, comCurrency)})`;
          }
          const comNotes = `${matchedCom.notes || 'Theo quy tắc đối tác'}${tierNote}${minNoteSuffix}`.trim();
          const comConf: QuoteConfidence = options.isOpsConfirmedBatch ? 'OPS_CONFIRMED' : 'FROM_FILE';
          if (comCurrency === rateCurrency) {
            currentTotal = roundMoney(currentTotal + fee, rateCurrency);
            breakdown.push({
              code: `SURCHARGE_${matchedCom.commodityCode}`,
              labelVi: `Phụ thu mặt hàng: ${matchedCom.commodityNameVi}`,
              amount: fee,
              status: 'CHARGED',
              confidence: comConf,
              sourceRef: comSourceRef,
              notes: comNotes,
            });
          } else if (comCurrency === 'VND') {
            addFixedVndFee(
              `SURCHARGE_${matchedCom.commodityCode}`,
              `Phụ thu mặt hàng: ${matchedCom.commodityNameVi}`,
              fee,
              comNotes,
              comConf,
              comSourceRef,
            );
          } else {
            const comFxToVnd = options?.fxRates?.[comCurrency];
            const rateFxToVnd = rateCurrency === 'VND' ? 1 : options?.fxRates?.[rateCurrency];
            if (comFxToVnd && comFxToVnd > 0 && rateFxToVnd && rateFxToVnd > 0) {
              const feeInVnd = fee * comFxToVnd;
              const converted = roundMoney(feeInVnd / rateFxToVnd, rateCurrency);
              currentTotal = roundMoney(currentTotal + converted, rateCurrency);
              breakdown.push({
                code: `SURCHARGE_${matchedCom.commodityCode}`,
                labelVi: `Phụ thu mặt hàng: ${matchedCom.commodityNameVi}`,
                amount: converted,
                status: 'CHARGED',
                confidence: comConf,
                sourceRef: comSourceRef,
                notes: `${comNotes} · Quy đổi ${formatMoney(fee, comCurrency)} × ${comFxToVnd.toLocaleString('vi-VN')} = ${formatMoney(converted, rateCurrency)}`,
              });
            } else {
              setLockReason(
                `Phụ thu "${matchedCom.commodityNameVi}" đang niêm yết bằng ${comCurrency} (${formatMoney(fee, comCurrency)}) — chưa có tỷ giá quy đổi sang ${rateCurrency}.`,
              );
              breakdown.push({
                code: `SURCHARGE_${matchedCom.commodityCode}`,
                labelVi: `Phụ thu mặt hàng: ${matchedCom.commodityNameVi}`,
                amount: 0,
                status: 'UNKNOWN',
                confidence: comConf,
                sourceRef: comSourceRef,
                notes: `Chưa quy đổi ${formatMoney(fee, comCurrency)} sang ${rateCurrency} (chưa có tỷ giá FX)`,
              });
            }
          }
        }
      } else if (
        options.commodityOwners &&
        partnerComs.length === 0 &&
        !options.commodityOwners.some(
          (c) =>
            c.partnerId === selectedRate!.partnerId &&
            matchesPricingRuleScope(c, selectedRate!) &&
            matchesRegionTarget(c.targetRegion, selectedRate!.regionCode),
        )
      ) {
        // So sánh giá dùng một mã loại hàng cho mọi đại lý: bảng không có loại hàng đó thì nói đúng như vậy
        setLockReason(
          // Không in tên sheet: dòng kết quả đã cho biết bảng nào, và Sales không xem giá vốn không được thấy tên sheet
          `Bảng giá này không có phụ thu cho loại hàng "${req.commodityLabel || req.commodityCode}" ở tuyến này, nên chưa báo giá được khi chọn loại hàng này. Chọn hàng thường (không phụ thu) hoặc một loại hàng có trong bảng giá này.`,
        );
        breakdown.push({
          code: 'SURCHARGE_CUSTOM',
          labelVi: `Phụ thu mặt hàng: ${req.commodityLabel || req.commodityCode}`,
          amount: 0,
          status: 'UNKNOWN',
          confidence: 'FROM_FILE',
          notes: 'Bảng giá này không có loại hàng đã chọn',
        });
      } else {
        setLockReason(
          `Phụ thu cho loại hàng "${req.commodityLabel || req.commodityCode}" của ${selectedRate.partnerId} chưa được duyệt, nên chưa báo giá được (tuyến ${selectedRate.regionCode}${selectedRate.provenance.sheetName ? `, sheet "${selectedRate.provenance.sheetName}"` : ''}). Báo Ops duyệt khoản này trong danh sách phụ phí của bảng giá (mục Kiểm duyệt).`,
        );
        breakdown.push({
          code: 'SURCHARGE_CUSTOM',
          labelVi: `Phụ thu mặt hàng: ${req.commodityCode}`,
          amount: 0,
          status: 'UNKNOWN',
          confidence: 'FROM_FILE',
          notes: `CHƯA RÕ: Không tìm thấy quy tắc ${req.commodityCode} phù hợp tuyến/vận chuyển này`,
        });
      }
    }

    // Add Remote Area Surcharge / Exemptions (Strict partner catalog & UPS B48 exemptions)
    if (req.destinationZip && req.destinationZip.trim()) {
      const zipInput = req.destinationZip.trim();
      const hasVsvxExempt = (options.exemptFlags || []).includes('VSVX');

      if (hasVsvxExempt) {
        breakdown.push({
          code: 'SURCHARGE_REMOTE_EXEMPT',
          labelVi: `Miễn phụ phí vùng xa / AHC / Dân cư (${zipInput})`,
          amount: 0,
          status: 'INCLUDED',
          confidence: options.isOpsConfirmedBatch ? 'OPS_CONFIRMED' : 'FROM_FILE',
          sourceRef: `Ô B48 · Sheet ${selectedRate.provenance.sheetName || 'UPS'}`,
          notes: `Áp dụng quy tắc miễn ${(options.exemptFlags || []).join(', ')} cho Postcode ${zipInput}`,
        });
      } else if (options.skipRemoteZipCheck) {
        breakdown.push({
          code: 'ZIP_ZONE_ROUTED',
          labelVi: `Định tuyến vùng theo Postcode (${zipInput})`,
          amount: 0,
          status: 'INCLUDED',
          confidence: options.isOpsConfirmedBatch ? 'OPS_CONFIRMED' : 'FROM_FILE',
          sourceRef: 'Bảng tra Postcode TOLL/AUPOST',
          notes: `Postcode ${zipInput} đã ánh xạ vào đúng cột giá ${selectedRate.destZone}`,
        });
      } else {
        const postalRegion = resolvePostalRegion(req.countryHint, selectedRate.regionCode);
        const lookupKeys = buildRemoteZipLookupKeys(zipInput, postalRegion);
        const matches = Array.from(new Set(remoteZipcodes.values())).filter((row) =>
          row.partnerId === selectedRate!.partnerId &&
          row.targetRegion === postalRegion &&
          (!row.receiptId || row.receiptId === selectedRate!.receiptId) &&
          (!row.serviceCode || row.serviceCode === selectedRate!.serviceCode) &&
          lookupKeys.includes(row.zipcode.trim().toUpperCase().replace(/\s+/g, '')),
        );
        const higher = provisionalHigherFee(matches);
        const remoteInfo = matches.length === 1 ? matches[0] : higher;
        if (higher) {
          const fees = matches.map((m) => formatMoney(m.surchargeAmount, m.currency || 'VND')).join(' và ');
          assumptions.push({
            code: 'REMOTE_ZIP_PROVISIONAL',
            messageVi: `ZIP "${zipInput}" có ${matches.length} mức phí vùng xa (${fees}). Đang tính mức cao hơn làm giá tạm; hỏi đại lý trước khi gửi khách.`,
            priceImpact: 'UNKNOWN',
            sourceRef: `Sheet Remote ${postalRegion}`,
          });
        } else if (matches.length > 1) {
          setLockReason('Có nhiều quy tắc ZIP/Remote cùng khớp chưa xác minh quan hệ kết hợp.');
        }

        if (options.heldRemoteZones?.length) {
          const held = options.heldRemoteZones.join(', ');
          setLockReason(
            `Postcode "${zipInput}" thuộc nhóm vùng xa ${held} đang giữ lại, chưa tính được phí. Mở bảng giá và duyệt nhóm này rồi báo giá.`,
          );
          breakdown.push({
            code: 'SURCHARGE_REMOTE_CHECK',
            labelVi: `Phụ phí vùng xa (${held}) đang giữ lại`,
            amount: 0,
            status: 'UNKNOWN',
            confidence: 'FROM_FILE',
            sourceRef: `Sheet Remote ${postalRegion}`,
            notes: `Postcode ${zipInput} nằm trong nhóm chưa được duyệt mức thu`,
          });
        } else if (remoteInfo) {
          const remConf: QuoteConfidence = options.isOpsConfirmedBatch ? 'OPS_CONFIRMED' : 'FROM_FILE';
          if (remoteInfo.surchargeAmount > 0) {
            const perPackage = remoteInfo.surchargeUnit === 'PER_PACKAGE';
            if (perPackage && !req.packageCount) {
              assumptions.push({
                code: 'PACKAGE_COUNT_ASSUMED',
                messageVi: 'Phụ phí vùng xa tính theo kiện; chưa nhập số kiện nên mới tính 1 kiện.',
                priceImpact: 'RAISES',
                sourceRef: `Sheet Remote ${postalRegion}`,
              });
            }
            const remoteCurrency = (remoteInfo.currency || 'VND').toUpperCase();
            const rawFee =
              remoteInfo.surchargeUnit === 'PER_KG'
                ? roundMoney(remoteInfo.surchargeAmount * chargeableWeightKg, remoteCurrency)
                : remoteInfo.surchargeAmount * (perPackage ? req.packageCount || 1 : 1);
            if (remoteCurrency === rateCurrency) {
              currentTotal = roundMoney(currentTotal + rawFee, rateCurrency);
              breakdown.push({
                code: `SURCHARGE_${remoteInfo.zoneType}`,
                labelVi: `Phụ phí địa chỉ vùng xa (${remoteInfo.zoneType})`,
                amount: rawFee,
                status: 'CHARGED',
                confidence: remConf,
                sourceRef: `Sheet Remote ${postalRegion}`,
                notes: `Postcode ${zipInput} thuộc danh mục vùng sâu vùng xa đối tác (${formatMoney(rawFee, remoteCurrency)})`,
              });
            } else if (remoteCurrency === 'VND') {
              addFixedVndFee(
                `SURCHARGE_${remoteInfo.zoneType}`,
                `Phụ phí địa chỉ vùng xa (${remoteInfo.zoneType})`,
                rawFee,
                `Postcode ${zipInput} thuộc danh mục vùng sâu vùng xa đối tác (${rawFee.toLocaleString('vi-VN')}đ)`,
                remConf,
                `Sheet Remote ${postalRegion}`,
              );
            } else {
              const remFxToVnd = options?.fxRates?.[remoteCurrency];
              const rateFxToVnd = rateCurrency === 'VND' ? 1 : options?.fxRates?.[rateCurrency];
              if (remFxToVnd && remFxToVnd > 0 && rateFxToVnd && rateFxToVnd > 0) {
                const converted = roundMoney((rawFee * remFxToVnd) / rateFxToVnd, rateCurrency);
                currentTotal = roundMoney(currentTotal + converted, rateCurrency);
                breakdown.push({
                  code: `SURCHARGE_${remoteInfo.zoneType}`,
                  labelVi: `Phụ phí địa chỉ vùng xa (${remoteInfo.zoneType})`,
                  amount: converted,
                  status: 'CHARGED',
                  confidence: remConf,
                  sourceRef: `Sheet Remote ${postalRegion}`,
                  notes: `Postcode ${zipInput} (${formatMoney(rawFee, remoteCurrency)} × ${remFxToVnd.toLocaleString('vi-VN')} = ${formatMoney(converted, rateCurrency)})`,
                });
              } else {
                setLockReason(
                  `Phụ phí vùng xa Postcode "${zipInput}" niêm yết bằng ${remoteCurrency} (${formatMoney(rawFee, remoteCurrency)}) — chưa có tỷ giá quy đổi sang ${rateCurrency}.`,
                );
                breakdown.push({
                  code: `SURCHARGE_${remoteInfo.zoneType}`,
                  labelVi: `Phụ phí vùng xa (${remoteInfo.zoneType})`,
                  amount: 0,
                  status: 'UNKNOWN',
                  confidence: remConf,
                  sourceRef: `Sheet Remote ${postalRegion}`,
                  notes: `Chưa có tỷ giá FX cho ${formatMoney(rawFee, remoteCurrency)}`,
                });
              }
            }
          } else {
            setLockReason(
              `Postcode "${zipInput}" nằm trong danh mục vùng xa (${remoteInfo.zoneType}) của đối tác nhưng bảng gốc chưa nêu mức tiền phụ phí.`,
            );
            breakdown.push({
              code: `SURCHARGE_${remoteInfo.zoneType}`,
              labelVi: `Phụ phí vùng xa (${remoteInfo.zoneType})`,
              amount: 0,
              status: 'UNKNOWN',
              confidence: remConf,
              notes: `Thuộc vùng xa ${remoteInfo.zoneType} nhưng file nguồn chưa ghi đơn giá tiền`,
            });
          }
        } else if (matches.length === 0 && postalRegion === 'UK' && !isUkPostcode(zipInput)) {
          setLockReason(`Postcode "${zipInput}" không đúng dạng mã bưu chính UK, chưa đối chiếu được vùng xa.`);
        } else if (!options.partnerHasRemoteCatalog) {
          // Vẫn ra giá để nội bộ tham khảo; cửa xuất báo giá chặn gửi khách theo dòng UNKNOWN bên dưới
          assumptions.push({
            code: 'REMOTE_AREA_UNCHECKED',
            messageVi: `Chưa kiểm được vùng xa cho "${zipInput}" vì chưa có danh sách ZIP/Postcode vùng xa đã duyệt của đại lý (chưa gửi, hoặc đang giữ chờ duyệt). Giá có thể tăng; chưa gửi khách được.`,
            priceImpact: 'RAISES',
          });
          breakdown.push({
            code: 'SURCHARGE_REMOTE_CHECK',
            labelVi: 'Kiểm tra phụ phí vùng xa (Postcode)',
            amount: 0,
            status: 'UNKNOWN',
            confidence: 'FROM_FILE',
            notes: `Chưa có dữ liệu vùng xa của đối tác ${selectedRate.partnerId} để đối chiếu "${zipInput}"`,
          });
        } else {
          breakdown.push({
            code: 'SURCHARGE_REMOTE_CHECK',
            labelVi: 'Kiểm tra phụ phí vùng xa (Postcode)',
            amount: 0,
            status: 'INCLUDED',
            confidence: options.isOpsConfirmedBatch ? 'OPS_CONFIRMED' : 'FROM_FILE',
            sourceRef: `Sheet Remote ${postalRegion}`,
            notes: `Postcode ${zipInput} không nằm trong danh mục vùng xa đã nạp của đối tác (Metro)`,
          });
        }
      }
    }

    // Phí bắt buộc theo đúng loại tiền niêm yết: VND đi qua addFixedVndFee; cùng loại tiền với đơn giá thì cộng thẳng,
    // khác thì quy đổi qua tỷ giá đã duyệt; không có tỷ giá thì khoá.
    const addMandatoryFee = (code: string, labelVi: string, fee: number, feeCurrency: string, notes: string) => {
      if (feeCurrency === 'VND') {
        addFixedVndFee(code, labelVi, fee, notes);
        return;
      }
      if (feeCurrency === rateCurrency) {
        currentTotal = roundMoney(currentTotal + fee, rateCurrency);
        breakdown.push({ code, labelVi, amount: fee, status: 'CHARGED', notes: `${notes} (${formatMoney(fee, feeCurrency)})` });
        return;
      }
      const feeFxToVnd = options?.fxRates?.[feeCurrency];
      const rateFxToVnd = rateCurrency === 'VND' ? 1 : options?.fxRates?.[rateCurrency];
      if (feeFxToVnd && feeFxToVnd > 0 && rateFxToVnd && rateFxToVnd > 0) {
        const converted = roundMoney((fee * feeFxToVnd) / rateFxToVnd, rateCurrency);
        currentTotal = roundMoney(currentTotal + converted, rateCurrency);
        breakdown.push({ code, labelVi, amount: converted, status: 'CHARGED',
          notes: `${notes} · Quy đổi ${formatMoney(fee, feeCurrency)} × ${feeFxToVnd.toLocaleString('vi-VN')} = ${formatMoney(converted, rateCurrency)}` });
        return;
      }
      setLockReason(
        `Phụ phí bắt buộc "${labelVi}" niêm yết bằng ${feeCurrency} (${formatMoney(fee, feeCurrency)}) — chưa có tỷ giá quy đổi sang ${rateCurrency}.`,
      );
      breakdown.push({ code, labelVi, amount: 0, status: 'UNKNOWN', notes: `Chưa có tỷ giá FX cho ${formatMoney(fee, feeCurrency)}` });
    };

    // Apply Mandatory Baseline Fees attached to this sheet/service (e.g. Go Green, Peak Season, US Import)
    const scopedMandatory = mandatoryFees.filter(
      (f) => matchesPricingRuleScope(f, selectedRate),
    );

    // Check unresolved duplicate non-peak mandatory fee conflicts (RV-06)
    const nonPeakMandatory = scopedMandatory.filter((f) => !f.commodityCode.includes('PEAK_'));
    const byMandCode = new Map<string, MandatoryFeeModel[]>();
    for (const mf of nonPeakMandatory) {
      if (
        mf.targetRegion === 'ALL' ||
        mf.targetRegion === 'MULTI_ZONE' ||
        mf.targetRegion === selectedRate.regionCode
      ) {
        const list = byMandCode.get(mf.commodityCode) || [];
        list.push(mf);
        byMandCode.set(mf.commodityCode, list);
      }
    }

    for (const [mCode, group] of byMandCode.entries()) {
      const hasConflict =
        group.length > 1 &&
        !group.every((g) => g.combinationMode === 'ADDITIVE');
      if (hasConflict) {
        setLockReason(
          `Có ${group.length} quy tắc phụ phí "${group[0].commodityNameVi}" xung đột chưa xác minh quan hệ kết hợp.`,
        );
        breakdown.push({
          code: `MANDATORY_${mCode}`,
          labelVi: `${group[0].commodityNameVi} (Xung đột quy tắc)`,
          amount: 0,
          status: 'UNKNOWN',
          notes: 'Trùng nhiều mức phí cùng phạm vi ở trạng thái UNRESOLVED (HOLD)',
        });
        continue;
      }

      for (const mf of group) {
        if (mf.surchargeUnit === 'NOTE_ONLY' || mf.surchargeUnit === 'UNKNOWN_AMOUNT' || !Number.isFinite(mf.surchargeAmount) || mf.surchargeAmount <= 0) {
          setLockReason(`Phụ phí bắt buộc "${mf.commodityNameVi}" chưa có mức tiền/công thức được xác minh.`);
          breakdown.push({ code: `MANDATORY_${mf.commodityCode}`, labelVi: mf.commodityNameVi,
            amount: 0, status: 'UNKNOWN', notes: mf.notes || 'Chưa xác minh mức phí bắt buộc' });
          continue;
        }
        if (mf.surchargeUnit === 'PERCENT' && mf.surchargeAmount > 0) {
          const fee = roundMoney(level1Raw * (mf.surchargeAmount / 100), rateCurrency);
          currentTotal = roundMoney(currentTotal + fee, rateCurrency);
          breakdown.push({
            code: `MANDATORY_${mf.commodityCode}`,
            labelVi: mf.commodityNameVi,
            amount: fee,
            status: 'CHARGED',
            notes:
              mf.notes ||
              `Phụ phí bắt buộc (${formatPct(mf.surchargeAmount)}) từ sheet ${mf.sourceSheetName || ''}`,
          });
          continue;
        }
        if (mf.surchargeAmount <= 0) continue;
        const feeCurrency = (mf.currency || 'VND').toUpperCase();
        const mandCode = `MANDATORY_${mf.commodityCode}`;
        const mandNotes =
          mf.notes ||
          `Phụ phí bắt buộc từ sheet ${mf.sourceSheetName || ''} (Dòng ${mf.sourceRowIndex || '—'})`;
        // Theo món: chưa nhập số món thì khoá (như phụ thu mặt hàng). Theo kiện: chưa nhập số kiện thì tính 1 kiện
        // và ghi rõ giả định (như phụ phí vùng xa), không lặng lẽ coi là phí một lần
        if (mf.surchargeUnit === 'PER_ITEM' && !(req.itemCount && req.itemCount > 0)) {
          setLockReason(`Phụ phí bắt buộc "${mf.commodityNameVi}" tính theo món: cần nhập số món để báo giá.`);
          breakdown.push({ code: mandCode, labelVi: mf.commodityNameVi, amount: 0, status: 'UNKNOWN',
            notes: `${mandNotes} · Chưa có số món / chai / cái` });
          continue;
        }
        if (mf.surchargeUnit === 'PER_PACKAGE' && !(req.packageCount && req.packageCount > 0)) {
          assumptions.push({
            code: 'PACKAGE_COUNT_ASSUMED',
            messageVi: `Phụ phí bắt buộc "${mf.commodityNameVi}" tính theo kiện; chưa nhập số kiện nên mới tính 1 kiện.`,
            priceImpact: 'RAISES',
            sourceRef: mf.sourceSheetName ? `Sheet ${mf.sourceSheetName}` : undefined,
          });
        }
        const count =
          mf.surchargeUnit === 'PER_ITEM' ? (req.itemCount as number) : mf.surchargeUnit === 'PER_PACKAGE' ? req.packageCount || 1 : 1;
        let fee =
          mf.surchargeUnit === 'PER_KG'
            ? roundMoney(mf.surchargeAmount * chargeableWeightKg, feeCurrency)
            : mf.surchargeUnit === 'PER_ITEM' || mf.surchargeUnit === 'PER_PACKAGE'
              ? roundMoney(mf.surchargeAmount * count, feeCurrency)
              : mf.surchargeAmount;
        if (mf.minSurchargeAmount && mf.minSurchargeAmount > 0 && fee < mf.minSurchargeAmount) {
          fee = mf.minSurchargeAmount;
        }
        addMandatoryFee(mandCode, mf.commodityNameVi, fee, feeCurrency, mandNotes);
      }
    }

    const regionalPeakFees = scopedMandatory.filter((f) => f.commodityCode.includes('PEAK_'));
    if (regionalPeakFees.length > 0) {
      const targetPeakRegion = mapCountryToPeakRegion(req.countryHint, selectedRate.regionCode);
      const peakMatches = targetPeakRegion
        ? regionalPeakFees.filter((f) => f.targetRegion === targetPeakRegion || f.targetRegion === 'ALL')
        : [];
      const matchedPeak = peakMatches.length === 1 ? peakMatches[0] : undefined;
      if (matchedPeak && matchedPeak.surchargeAmount > 0) {
        const peakCurrency = (matchedPeak.currency || 'VND').toUpperCase();
        const fee =
          matchedPeak.surchargeUnit === 'PER_KG'
            ? roundMoney(matchedPeak.surchargeAmount * chargeableWeightKg, peakCurrency)
            : matchedPeak.surchargeAmount;
        addMandatoryFee(
          `MANDATORY_${matchedPeak.commodityCode}`,
          matchedPeak.commodityNameVi,
          fee,
          peakCurrency,
          matchedPeak.notes ||
            `Áp dụng theo nước nhận ${req.countryHint || targetPeakRegion} (Dòng ${matchedPeak.sourceRowIndex || '—'})`,
        );
      } else {
        const minAmt = Math.min(...regionalPeakFees.map((p) => p.surchargeAmount));
        const maxAmt = Math.max(...regionalPeakFees.map((p) => p.surchargeAmount));
        setLockReason(
          `Bảng giá có Phí cao điểm bắt buộc theo khu vực (${minAmt.toLocaleString('vi-VN')}–${maxAmt.toLocaleString('vi-VN')} đ/kg). Cần nhập nước nhận (VD: "đi Mỹ", "đi Anh") để cộng đúng khu vực.`,
        );
        breakdown.push({
          code: 'MANDATORY_PEAK_SURCHARGE',
          labelVi: 'Phí cao điểm theo khu vực (Bắt buộc)',
          amount: 0,
          status: 'UNKNOWN',
          notes: `Dao động ${minAmt.toLocaleString('vi-VN')}–${maxAmt.toLocaleString('vi-VN')} đ/kg theo châu lục — chưa xác định nước nhận`,
        });
      }
    }

    // Add Dynamic VAT (inherit Condition 4 8% FROM_FILE when scope-unconfirmed, track TRUNCATED_NEU_LAY)
    const vatCondM = rateFootnote.match(/\[VAT_COND:([^\]]+)\]/);
    const vatCond = vatCondM ? vatCondM[1] : null;
    const vatSrcM = rateFootnote.match(/\[VAT_SRC:([^\]]+)\]/);
    const vatSrcRef = vatSrcM ? vatSrcM[1] : `Sheet ${selectedRate.provenance.sheetName || ''}`;
    const shouldApplyVat = req.requireVat !== false;
    let appliedVatPercent: number | undefined;

    if (selectedRate.vatStatus === 'INCLUDED') {
      breakdown.push({
        code: 'TAX_VAT',
        labelVi: 'Thuế GTGT (VAT)',
        amount: 0,
        status: 'INCLUDED',
        confidence: rateConfidence,
        sourceRef: vatSrcRef,
        notes: 'Đã bao gồm VAT trong đơn giá',
      });
    } else if (shouldApplyVat && selectedRate.vatStatus === 'EXCL' && reducedVatExpired(selectedRate.vatRatePercent, req.shipDate)) {
      setLockReason(REDUCED_VAT_EXPIRED_REASON);
      breakdown.push({
        code: 'TAX_VAT',
        labelVi: 'Thuế GTGT (VAT)',
        amount: 0,
        status: 'UNKNOWN',
        confidence: 'FROM_FILE',
        sourceRef: vatSrcRef,
        notes: REDUCED_VAT_EXPIRED_REASON,
      });
    } else if (selectedRate.vatStatus !== 'EXCL' ||
      (shouldApplyVat && (selectedRate.vatRatePercent === undefined || selectedRate.vatRatePercent === null))) {
      setLockReason('Chưa xác minh trạng thái hoặc tỷ lệ VAT; không được tự suy ra 0đ hay 8%.');
      breakdown.push({
        code: 'TAX_VAT',
        labelVi: 'Thuế GTGT (VAT)',
        amount: 0,
        status: 'UNKNOWN',
        confidence: 'FROM_FILE',
        sourceRef: vatSrcRef,
        notes: 'Cần xác minh VAT từ nguồn trước khi kết luận ALL-IN',
      });
    } else if (shouldApplyVat && selectedRate.vatRatePercent !== null && selectedRate.vatRatePercent !== undefined) {
      const vatPct = selectedRate.vatRatePercent;
      appliedVatPercent = vatPct;
      const vatAmount = roundMoney(currentTotal * (vatPct / 100), rateCurrency);
      currentTotal = roundMoney(currentTotal + vatAmount, rateCurrency);
      const vatConf: QuoteConfidence = options.isOpsConfirmedBatch ? 'OPS_CONFIRMED' : 'FROM_FILE';
      let vatNote = 'Áp dụng thuế GTGT theo quy tắc file bảng giá';
      if (vatCond === 'COMPANY_DEFAULT_SCOPE_UNCONFIRMED') {
        vatNote = `Kế thừa chính sách chung (${vatSrcRef}) — chờ Ops xác nhận phạm vi`;
        assumptions.push({
          code: 'VAT_COMPANY_DEFAULT_SCOPE',
          messageVi: `VAT ${formatPct(vatPct)} kế thừa Điều 4 Chính Sách Đền Bù (${vatSrcRef}); chờ Ops xác nhận phạm vi chính thức.`,
          priceImpact: 'NEUTRAL',
          sourceRef: vatSrcRef,
        });
      } else if (vatCond === 'TRUNCATED_NEU_LAY') {
        vatNote = `Câu VAT bị cụt "...nếu lấy" (${vatSrcRef}) — tạm tính VAT ${formatPct(vatPct)}`;
        assumptions.push({
          code: 'VAT_TRUNCATED_NEU_LAY',
          messageVi: `Ghi chú VAT trên sheet "${selectedRate.provenance.sheetName || ''}" kết thúc ở "...nếu lấy" chưa rõ vế sau; tạm cộng VAT ${formatPct(vatPct)}.`,
          priceImpact: 'NEUTRAL',
          sourceRef: vatSrcRef,
        });
      }
      breakdown.push({
        code: 'TAX_VAT',
        labelVi: `Thuế GTGT (VAT ${formatPct(vatPct)})`,
        amount: vatAmount,
        status: 'CHARGED',
        confidence: vatConf,
        sourceRef: vatSrcRef,
        notes: vatNote,
      });
    } else {
      breakdown.push({
        code: 'TAX_VAT',
        labelVi: 'Thuế GTGT (VAT)',
        amount: 0,
        status: 'EXCLUDED',
        confidence: rateConfidence,
        sourceRef: vatSrcRef,
        notes: 'Chưa bao gồm VAT (theo yêu cầu không xuất VAT)',
      });
    }

    if (isQuotable) {
      level3Final = currentTotal;
    }

    // Khoản file để ngoài giá phải hiện thành một dòng, kể cả trên phiếu gửi khách
    for (const fee of EXCLUDED_FEES) {
      if (!assumptions.some((a) => a.code === fee.code)) continue;
      breakdown.push({
        code: fee.lineCode,
        labelVi: fee.label,
        amount: 0,
        status: 'UNKNOWN',
        confidence: rateConfidence,
        notes: 'Chưa gồm trong tổng',
      });
    }

    const quoteStatus: QuoteStatus = !isQuotable
      ? 'BLOCKED'
      : assumptions.length > 0
        ? 'QUOTABLE_WITH_ASSUMPTIONS'
        : 'QUOTABLE';

    const overallConfidence: QuoteConfidence = options.isOpsConfirmedBatch
      ? 'OPS_CONFIRMED'
      : breakdown.some((b) => b.confidence === 'INFERRED_AI')
        ? 'INFERRED_AI'
        : 'FROM_FILE';

    const partnerNameMap: Record<string, string> = {
      NAM_DE: 'NAM ĐẾ LOGISTICS',
      KANGO: 'KANGO LOGISTICS',
      LOGASIA: 'LOGASIA LOGISTICS',
      SPT: 'SPT EXPRESS',
    };

    return {
      partnerId: selectedRate.partnerId,
      partnerName: partnerNameMap[selectedRate.partnerId] || selectedRate.partnerId,
      serviceCode: selectedRate.serviceCode,
      serviceName: selectedRate.serviceName,
      region: selectedRate.regionCode,
      currency: rateCurrency,
      weightKg: req.weightKg,
      dimWeightKg,
      chargeableWeightKg,
      level1RawRate: level1Raw,
      level2BaselineAllin: level2Baseline,
      level3FinalAllin: level3Final,
      appliedVatPercent,
      fuelStatus: selectedRate.fuelStatus,
      quoteStatus,
      confidence: overallConfidence,
      isQuotable,
      unquotableReason,
      assumptions,
      mayIncur,
      breakdown,
      provenance: selectedRate.provenance,
    };
  }
}
