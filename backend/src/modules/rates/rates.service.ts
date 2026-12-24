import { parseViolationReasons } from '@domain/violation-reasons';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { PARTNER_CATALOG } from '@domain/partner-code';
import { unitAllin } from '@domain/unit-allin';
import { vnToday } from '@domain/vn-date';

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
    const whereClause: Record<string, unknown> = {
      // Lọc theo cân bắt đầu của nấc: nấc "1001+" (lưu tới 99999) vẫn phải hiện
      weightFrom: { lte: maxWeight },
      ruleCheckStatus: { not: 'ERROR' },
      batch: this.buildActiveBatchFilter(),
    };

    if (region && region !== 'ALL') {
      whereClause.regionCode = region;
    }

    if (partnerId) {
      whereClause.partnerId = partnerId;
    }

    const items = await this.prisma.candidateItem.findMany({
      where: whereClause,
      orderBy: [{ weightFrom: 'asc' }, { partnerId: 'asc' }],
      include: { batch: { select: { receipt: { select: { partnerName: true } } } } },
    });

    return items.map(({ batch, ...r }) => ({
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
      ...(() => {
        const u = unitAllin(r, vnToday());
        return { unit_allin: u.value, allin_lock_reason: u.lockReason };
      })(),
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
    }));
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
