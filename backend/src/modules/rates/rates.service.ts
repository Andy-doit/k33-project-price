import { parseViolationReasons } from '@domain/violation-reasons';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { CandidateItem, Prisma } from '@prisma/client';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { PARTNER_CATALOG } from '@domain/partner-code';
import { unitAllin } from '@domain/unit-allin';
import { vnToday } from '@domain/vn-date';
import { isLocalDelivery } from '@modules/quote/customer-view';

/** Mức cân lớn nhất màn "Bảng giá đang dùng" lấy (nấc "1001+" lưu tới 99999 vẫn hiện vì lọc theo cân bắt đầu) */
export const RATES_PAGE_MAX_WEIGHT = 10000;
export const RATES_PAGE_MAX_LIMIT = 500;

/** Thứ tự hiển thị: cân tăng dần, đại lý, rồi id để chia trang không lệch giữa các lần gọi */
const RATES_ORDER: Prisma.CandidateItemOrderByWithRelationInput[] = [{ weightFrom: 'asc' }, { partnerId: 'asc' }, { id: 'asc' }];

/** Cùng cách lọc màn cũ làm ở trình duyệt: tách phí giao nội địa, tìm không phân biệt hoa thường trong 4 cột */
function rateMatcher(query: RatesListQuery) {
  const wantLocal = query.local === true;
  const q = (query.q || '').trim().toLowerCase();
  return (r: { destZone: string; serviceName: string; sourceSheetName: string }, partnerName: string): boolean => {
    if (isLocalDelivery(r.destZone) !== wantLocal) return false;
    if (!q) return true;
    return (
      r.serviceName.toLowerCase().includes(q) ||
      partnerName.toLowerCase().includes(q) ||
      (r.destZone || '').toLowerCase().includes(q) ||
      (r.sourceSheetName || '').toLowerCase().includes(q)
    );
  };
}

export interface RateExportRow {
  id: string;
  partner_name: string;
  service_name: string;
  region: string;
  dest_zone: string;
  weight_kg: number;
  weight_step: number | null;
  rate_unit: string;
  currency: string;
  base_rate: number;
  fuel_status: string;
  fuel_rate_percent: number | null;
  vat_status: string;
  vat_rate_percent: number | null;
  unit_allin: number | null;
  allin_lock_reason: string | null;
  provenance: { sheet_name: string; cell_address: string };
}

export interface RatesListQuery {
  region?: string;
  q?: string;
  local?: boolean;
  offset?: number;
  limit?: number;
}

@Injectable()
export class RatesService {
  constructor(private prisma: PrismaService) {}

  private buildActiveBatchFilter(targetDate?: string) {
    const refDate = targetDate || vnToday();
    return {
      batchStatus: 'ACTIVE',
      AND: [
        { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: refDate } }] },
        { OR: [{ effectiveTo: null }, { effectiveTo: { gte: refDate } }] },
      ],
    };
  }

  private resolvePartnerDisplayName(partnerId: string, receiptName?: string | null): string {
    return PARTNER_CATALOG[partnerId] || receiptName?.trim() || partnerId;
  }

  async getRates(region = 'ALL', maxWeight = 50, partnerId?: string) {
    const whereClause = this.ratesWhere(maxWeight, region, partnerId);
    const items = await this.prisma.candidateItem.findMany({
      where: whereClause,
      orderBy: [{ weightFrom: 'asc' }, { partnerId: 'asc' }],
      include: { batch: { select: { receipt: { select: { partnerName: true } } } } },
    });
    return items.map((r) => this.toRateItem(r));
  }

  /**
   * Màn "Bảng giá đang dùng": lọc tuyến / phí giao nội địa / chữ tìm và chia trang ở máy chủ.
   * Trước đây màn tải mọi giá một lần (25 bảng ≈ 40 nghìn dòng, 41 MB). Cách lọc giữ đúng như màn cũ:
   * tìm không phân biệt hoa thường trong tên dịch vụ, tên đại lý, vùng, tên sheet.
   */
  async listRates(query: RatesListQuery = {}) {
    const limit = Math.min(Math.max(Math.trunc(query.limit ?? 100), 1), RATES_PAGE_MAX_LIMIT);
    const offset = Math.max(Math.trunc(query.offset ?? 0), 0);
    const { ids, total, localCount, regions } = await this.filterRateIds(query);
    const pageIds = ids.slice(offset, offset + limit);
    const rows = pageIds.length
      ? await this.prisma.candidateItem.findMany({
          where: { id: { in: pageIds } },
          include: { batch: { select: { receipt: { select: { partnerName: true } } } } },
        })
      : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const items = pageIds.flatMap((id) => {
      const r = byId.get(id);
      return r ? [this.toRateItem(r)] : [];
    });
    return { items, total, offset, limit, local_count: localCount, regions };
  }

  /** Nút "Xuất Excel (.csv)": mọi dòng đã lọc, chỉ các cột file CSV cần (gọn hơn nhiều so với dòng đầy đủ) */
  async exportRates(query: RatesListQuery = {}): Promise<{ items: RateExportRow[]; total: number }> {
    const rows = await this.prisma.candidateItem.findMany({
      where: this.ratesWhere(RATES_PAGE_MAX_WEIGHT, query.region?.trim() || 'ALL'),
      select: {
        id: true, batchId: true, partnerId: true, serviceName: true, regionCode: true, destZone: true, weightTo: true, weightStep: true,
        rateUnit: true, currency: true, baseRate: true, baselineAllinRate: true, fuelStatus: true, fuelRatePercent: true,
        vatStatus: true, vatRatePercent: true, sourceSheetName: true, sourceCellAddress: true,
      },
      orderBy: RATES_ORDER,
    });
    const names = await this.receiptNames(rows.map((r) => r.batchId));
    const match = rateMatcher(query);
    const today = vnToday();
    const items: RateExportRow[] = [];
    for (const r of rows) {
      const partnerName = this.resolvePartnerDisplayName(r.partnerId, names.get(r.batchId));
      if (!match(r, partnerName)) continue;
      const u = unitAllin(r, today);
      items.push({
        id: r.id,
        partner_name: partnerName,
        service_name: r.serviceName,
        region: r.regionCode,
        dest_zone: r.destZone,
        weight_kg: r.weightTo,
        weight_step: r.weightStep ?? null,
        rate_unit: r.rateUnit || 'PER_SHIPMENT',
        currency: r.currency || 'VND',
        base_rate: r.baseRate,
        fuel_status: r.fuelStatus,
        fuel_rate_percent: r.fuelRatePercent ?? null,
        vat_status: r.vatStatus || 'UNKNOWN',
        vat_rate_percent: r.vatRatePercent,
        unit_allin: u.value,
        allin_lock_reason: u.lockReason,
        provenance: { sheet_name: r.sourceSheetName, cell_address: r.sourceCellAddress },
      });
    }
    return { items, total: items.length };
  }

  private async receiptNames(batchIds: string[]): Promise<Map<string, string | null>> {
    const ids = [...new Set(batchIds)];
    if (!ids.length) return new Map();
    const batches = await this.prisma.candidateBatch.findMany({
      where: { id: { in: ids } },
      select: { id: true, receipt: { select: { partnerName: true } } },
    });
    return new Map(batches.map((b) => [b.id, b.receipt?.partnerName ?? null]));
  }

  private ratesWhere(maxWeight: number, region?: string, partnerId?: string): Record<string, unknown> {
    const whereClause: Record<string, unknown> = {
      // Lọc theo cân bắt đầu của nấc: nấc "1001+" (lưu tới 99999) vẫn phải hiện
      weightFrom: { lte: maxWeight },
      ruleCheckStatus: { not: 'ERROR' },
      batch: this.buildActiveBatchFilter(),
    };
    if (region && region !== 'ALL') whereClause.regionCode = region;
    if (partnerId) whereClause.partnerId = partnerId;
    return whereClause;
  }

  /** Lọc trên các cột nhẹ, trả id theo đúng thứ tự hiển thị (cân, đại lý, id) */
  private async filterRateIds(query: RatesListQuery) {
    const region = query.region?.trim() || 'ALL';
    const [slim, regionGroups] = await Promise.all([
      this.prisma.candidateItem.findMany({
        where: this.ratesWhere(RATES_PAGE_MAX_WEIGHT, region),
        select: { id: true, batchId: true, partnerId: true, regionCode: true, destZone: true, serviceName: true, sourceSheetName: true },
        orderBy: RATES_ORDER,
      }),
      this.prisma.candidateItem.groupBy({ by: ['regionCode'], where: this.ratesWhere(RATES_PAGE_MAX_WEIGHT) }),
    ]);
    const names = await this.receiptNames(slim.map((r) => r.batchId));
    const match = rateMatcher(query);
    let localCount = 0;
    const ids: string[] = [];
    for (const r of slim) {
      if (isLocalDelivery(r.destZone)) localCount++;
      if (match(r, this.resolvePartnerDisplayName(r.partnerId, names.get(r.batchId)))) ids.push(r.id);
    }
    return { ids, total: ids.length, localCount, regions: regionGroups.map((g) => g.regionCode) };
  }

  private toRateItem(r: CandidateItem & { batch?: { receipt?: { partnerName: string | null } | null } | null }) {
    const { batch } = r;
    const u = unitAllin(r, vnToday());
    return {
      id: r.id,
      partner_id: r.partnerId,
      partner_name: this.resolvePartnerDisplayName(r.partnerId, batch?.receipt?.partnerName),
      carrier_code: r.carrierCode || 'SPECIAL_LINE',
      service_code: r.serviceCode,
      service_name: r.serviceName,
      region: r.regionCode,
      dest_zone: r.destZone,
      weight_kg: r.weightTo,
      weight_step: r.weightStep ?? null,
      min_billable_weight: r.minBillableWeight ?? null,
      rate_unit: r.rateUnit || 'PER_SHIPMENT',
      currency: r.currency || 'VND',
      base_rate: r.baseRate,
      fuel_status: r.fuelStatus,
      fuel_rate_percent: r.fuelRatePercent ?? null,
      vat_status: r.vatStatus || 'UNKNOWN',
      vat_rate_percent: r.vatRatePercent,
      baseline_allin: r.baselineAllinRate,
      unit_allin: u.value,
      allin_lock_reason: u.lockReason,
      provenance: {
        type: r.provenanceType || 'EXCEL_CELL',
        sheet_name: r.sourceSheetName,
        cell_address: r.sourceCellAddress,
        row_index: r.sourceRowIndex,
        col_index: r.sourceColIndex,
        raw_value: r.rawTextValue,
        footnote: r.footnoteText,
        bounding_box: r.sourceBoundingBox ? JSON.parse(r.sourceBoundingBox) : null,
      },
      rule_check_status: r.ruleCheckStatus,
      rule_violation_reasons: parseViolationReasons(r.ruleViolationReasons),
    };
  }

  async getActiveMandatoryFees(partnerId?: string) {
    const where: Record<string, unknown> = {
      ruleCategory: 'MANDATORY_FEE',
      ruleStatus: 'ACTIVE',
    };
    if (partnerId?.trim()) {
      where.partnerId = partnerId.trim().toUpperCase();
    }
    const rules = await this.prisma.surchargeRule.findMany({
      where,
      orderBy: [{ partnerId: 'asc' }, { sourceRowIndex: 'asc' }, { commodityCode: 'asc' }],
    });
    return rules.map((r) => ({
      id: r.id,
      partner_id: r.partnerId,
      partner_name: this.resolvePartnerDisplayName(r.partnerId),
      service_code: r.serviceCode,
      commodity_code: r.commodityCode,
      commodity_name_vi: r.commodityNameVi,
      target_region: r.targetRegion,
      surcharge_amount: r.surchargeAmount,
      surcharge_unit: r.surchargeUnit,
      currency: r.currency || 'VND',
      source_sheet_name: r.sourceSheetName,
      source_row_index: r.sourceRowIndex,
      notes: r.notes,
    }));
  }

  async getRegionsAndServices(batchId?: string) {
    let targetBatchFilter: Record<string, unknown> = this.buildActiveBatchFilter();
    let isPreview = false;

    if (batchId?.trim()) {
      targetBatchFilter = { id: batchId.trim() };
      const b = await this.prisma.candidateBatch.findUnique({
        where: { id: batchId.trim() },
        select: { batchStatus: true },
      });
      isPreview = b?.batchStatus !== 'ACTIVE';
    }

    const items = await this.prisma.candidateItem.findMany({
      where: {
        ruleCheckStatus: { not: 'ERROR' },
        batch: targetBatchFilter,
      },
      select: {
        batchId: true,
        regionCode: true,
        serviceCode: true,
        serviceName: true,
        partnerId: true,
        carrierCode: true,
        destZone: true,
        sourceSheetName: true,
        currency: true,
      },
      distinct: ['regionCode', 'serviceCode'],
    });

    const regionsSet = new Set<string>();
    const servicesByRegion: Record<string, any[]> = {};

    for (const item of items) {
      regionsSet.add(item.regionCode);
      if (!servicesByRegion[item.regionCode]) {
        servicesByRegion[item.regionCode] = [];
      }
      servicesByRegion[item.regionCode].push({
        service_code: item.serviceCode,
        service_name: item.serviceName,
        partner_id: item.partnerId,
        carrier_code: item.carrierCode || 'SPECIAL_LINE',
        dest_zone: item.destZone,
        source_sheet_name: item.sourceSheetName,
        currency: item.currency || 'VND',
        batch_id: item.batchId,
      });
    }

    return {
      is_preview: isPreview,
      batch_id: items[0]?.batchId || batchId || null,
      regions: Array.from(regionsSet),
      services_by_region: servicesByRegion,
    };
  }

  async getCommodities(partnerId?: string, batchId?: string) {
    let receiptId: string | undefined;
    let allowedStatuses = ['ACTIVE'];
    if (batchId?.trim()) {
      const b = await this.prisma.candidateBatch.findUnique({
        where: { id: batchId.trim() },
        select: { receiptId: true, batchStatus: true },
      });
      if (b?.receiptId) receiptId = b.receiptId;
      if (b && b.batchStatus !== 'ACTIVE') {
        allowedStatuses = ['ACTIVE', 'APPROVED', 'PENDING_REVIEW', 'HOLD'];
      }
    }

    const rows = await this.prisma.surchargeRule.findMany({
      where: {
        ruleCategory: { in: ['COMMODITY', 'IMPORT_SURCHARGE'] },
        ruleStatus: { in: allowedStatuses },
        ...(partnerId?.trim() ? { partnerId: partnerId.trim() } : {}),
        ...(receiptId ? { receiptId } : {}),
      },
      orderBy: [{ sourceSheetName: 'asc' }, { sourceRowIndex: 'asc' }],
    });

    return rows.map((r) => ({
      id: r.id,
      partner_id: r.partnerId,
      commodity_code: r.commodityCode,
      commodity_name_vi: r.commodityNameVi,
      target_region: r.targetRegion,
      surcharge_amount: r.surchargeAmount,
      surcharge_unit: r.surchargeUnit,
      currency: r.currency || 'VND',
      tiers_json: r.tiersJson || null,
      rule_status: r.ruleStatus,
      source_sheet_name: r.sourceSheetName,
      source_row_index: r.sourceRowIndex,
      notes: r.notes,
    }));
  }

  async getProvenance(sheetName: string, cellAddress: string) {
    const item = await this.prisma.candidateItem.findFirst({
      where: {
        sourceSheetName: sheetName,
        sourceCellAddress: cellAddress,
      },
    });

    if (!item) {
      throw new NotFoundException(`Không tìm thấy chứng cứ cho ô ${cellAddress} trong sheet ${sheetName}`);
    }

    return {
      item_id: item.id,
      partner_id: item.partnerId,
      service_name: item.serviceName,
      weight_kg: item.weightTo,
      base_rate: item.baseRate,
      fuel_status: item.fuelStatus,
      provenance: {
        type: item.provenanceType,
        sheet_name: item.sourceSheetName,
        cell_address: item.sourceCellAddress,
        row_index: item.sourceRowIndex,
        col_index: item.sourceColIndex,
        raw_value: item.rawTextValue,
        footnote: item.footnoteText,
      },
    };
  }
}
