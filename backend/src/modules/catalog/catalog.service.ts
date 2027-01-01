import { assertCurrencyCode, assertPlausibleRate } from '@domain/fx-sanity';
import { goodsKey } from '@domain/goods-key';
import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '@infrastructure/prisma/prisma.service';
import { randomUUID as uuidv4 } from 'crypto';
import { vnToday } from '@domain/vn-date';
import { batchStatusLabel } from '@domain/batch-status-label';

@Injectable()
export class CatalogService {
  constructor(private prisma: PrismaService) {}

  async getSheets() {
    const artifacts = await this.prisma.rawArtifact.findMany({
      include: { receipt: true },
    });

    const sheets: unknown[] = [];
    for (const art of artifacts) {
      try {
        const cat = JSON.parse(art.sheetCatalogJson || '[]') as unknown[];
        sheets.push(...cat);
      } catch {
        // Ignore malformed JSON catalog
      }
    }

    return sheets;
  }

  async getPartners() {
    return [
      { id: 'NAM_DE', name: 'NAM ĐẾ LOGISTICS', code: 'ND' },
      { id: 'KANGO', name: 'KANGO LOGISTICS', code: 'KG' },
      { id: 'LOGASIA', name: 'LOGASIA LOGISTICS', code: 'LOG' },
      { id: 'SPT', name: 'SPT EXPRESS', code: 'SPT' },
    ];
  }

  /** Mặc định chỉ quy tắc ACTIVE. Bảng chưa duyệt chỉ được dùng khi người dùng chủ động chọn. */
  async getCommodities(batchId?: string) {
    const selected = batchId?.trim()
      ? await this.prisma.candidateBatch.findUnique({
          where: { id: batchId.trim() },
          select: { receiptId: true, batchStatus: true },
        })
      : null;
    if (batchId?.trim() && !selected) return [];
    const rules = await this.prisma.surchargeRule.findMany({
      where: {
        ruleCategory: { in: ['COMMODITY', 'IMPORT_SURCHARGE'] },
        ...(selected && selected.batchStatus !== 'ACTIVE'
          ? { receiptId: selected.receiptId, ruleStatus: { in: ['ACTIVE', 'APPROVED', 'PENDING_REVIEW', 'HOLD'] } }
          : { ruleStatus: 'ACTIVE', ...(selected ? { receiptId: selected.receiptId } : {}) }),
      },
      orderBy: [{ partnerId: 'asc' }, { sourceRowIndex: 'asc' }],
    });

    // Khóa loại hàng tính từ tên lưu trong DB như khi so sánh giá, không từ nhãn "(chưa duyệt)" ghép mã
    const storedName = new Map<string, string | null>();
    // Loại hàng chưa duyệt vẫn phải chọn được (kèm nhãn): ẩn đi thì người dùng chọn "hàng thường" và báo thiếu phí
    if (!selected || selected.batchStatus === 'ACTIVE') {
      const live = selected
        ? [selected.receiptId]
        : (
            await this.prisma.candidateBatch.findMany({
              where: { batchStatus: 'ACTIVE' },
              select: { receiptId: true },
            })
          ).map((b) => b.receiptId);
      const waiting = await this.prisma.surchargeRule.findMany({
        where: {
          ruleCategory: { in: ['COMMODITY', 'IMPORT_SURCHARGE'] },
          ruleStatus: { in: ['PENDING_REVIEW', 'NEED_REVIEW', 'HOLD'] },
          receiptId: { in: live },
        },
        orderBy: [{ partnerId: 'asc' }, { sourceRowIndex: 'asc' }],
      });
      // Cùng mã mà khác tên là hai loại hàng (như khóa So sánh giá): chỉ bỏ dòng trùng cả mã lẫn tên
      const listedAs = (r: { partnerId: string; commodityCode: string | null; commodityNameVi: string | null }) =>
        `${r.partnerId}|${goodsKey(r.commodityCode ?? '', r.commodityNameVi)}`;
      const known = new Set(rules.map(listedAs));
      for (const r of waiting) {
        const key = listedAs(r);
        if (known.has(key)) continue;
        known.add(key);
        storedName.set(r.id, r.commodityNameVi);
        rules.push({
          ...r,
          commodityNameVi: `${r.commodityNameVi || r.commodityCode} (chưa duyệt)`,
          surchargeAmount: 0,
        });
      }
    }

    return rules.map((r) => ({
      partner_id: r.partnerId,
      charge_scope: r.chargeScope,
      target_region: r.targetRegion,
      commodity_code: r.commodityCode,
      commodity_name_vi: r.commodityNameVi,
      goods_key: r.commodityCode ? goodsKey(r.commodityCode, storedName.has(r.id) ? storedName.get(r.id) : r.commodityNameVi) : null,
      surcharge_amount: r.surchargeAmount,
      surcharge_unit: r.surchargeUnit,
      currency: r.currency || 'VND',
      tiers_json: r.tiersJson || null,
      rule_status: r.ruleStatus,
      source_sheet_name: r.sourceSheetName,
      notes: r.notes,
    }));
  }

  async getFxRates() {
    const rows = await this.prisma.fxRateConfig.findMany({
      orderBy: { currency: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      currency: r.currency,
      rate_to_vnd: r.rateToVnd,
      is_active: r.isActive === 1,
      updated_by: r.updatedBy,
      updated_at: r.updatedAt,
    }));
  }

  async upsertFxRate(currency: string, rateToVnd: number, actorName?: string, confirmed = false) {
    const cur = assertCurrencyCode(currency);
    if (!Number.isFinite(rateToVnd) || rateToVnd <= 0) {
      throw new BadRequestException('Tỷ giá quy đổi sang VND phải là số lớn hơn 0.');
    }
    assertPlausibleRate(cur, rateToVnd, confirmed);
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const updated = await this.prisma.fxRateConfig.upsert({
      where: { currency: cur },
      update: {
        rateToVnd,
        isActive: 1,
        updatedBy: actorName || 'Ops Admin',
        updatedAt: now,
      },
      create: {
        id: `fx-${cur.toLowerCase()}`,
        currency: cur,
        rateToVnd,
        isActive: 1,
        updatedBy: actorName || 'Ops Admin',
        updatedAt: now,
      },
    });
    return {
      id: updated.id,
      currency: updated.currency,
      rate_to_vnd: updated.rateToVnd,
      is_active: updated.isActive === 1,
      updated_by: updated.updatedBy,
      updated_at: updated.updatedAt,
    };
  }

  async getExcelNotes(partnerId?: string, sheetName?: string) {
    const where: Record<string, unknown> = {
      ruleCategory: {
        in: ['MANDATORY_FEE', 'COMMODITY', 'IMPORT_SURCHARGE', 'CONDITION_NOTE', 'UNSUPPORTED_RULE'],
      },
      ruleStatus: { in: ['ACTIVE', 'APPROVED', 'PENDING_REVIEW', 'HOLD', 'NEED_REVIEW'] },
    };
    if (partnerId?.trim()) {
      where.partnerId = partnerId.trim().toUpperCase();
    }

    const [rules, activeBatches] = await Promise.all([
      this.prisma.surchargeRule.findMany({
        where,
        orderBy: [{ sourceRowIndex: 'asc' }, { commodityCode: 'asc' }],
        take: 150,
      }),
      this.prisma.candidateBatch.findMany({
        where: {
          batchStatus: 'ACTIVE',
          ...(partnerId?.trim() ? { receipt: { partnerId: partnerId.trim().toUpperCase() } } : {}),
        },
        include: { receipt: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const filteredRules = sheetName?.trim()
      ? rules.filter(
          (r) =>
            !r.sourceSheetName ||
            r.sourceSheetName.trim().toLowerCase() === sheetName.trim().toLowerCase(),
        )
      : rules;

    const out: Array<{
      id: string;
      partner_id: string;
      category: string;
      charge_scope: string;
      title: string;
      amount: number | null;
      /** Mức tối thiểu file ghi kèm (VD "tối thiểu 300.000đ"); không có thì null */
      min_amount: number | null;
      unit: string;
      currency?: string;
      target_region: string;
      source_sheet_name: string | null;
      source_row_index: number | null;
      notes: string | null;
      rule_status: string;
      is_ai_extracted: boolean;
    }> = filteredRules.map((r) => ({
      id: r.id,
      partner_id: r.partnerId,
      category: r.ruleCategory,
      charge_scope: r.chargeScope,
      title: r.commodityNameVi || r.commodityCode || 'Lưu ý bảng giá',
      amount: r.ruleStatus === 'ACTIVE' && r.surchargeAmount > 0 ? r.surchargeAmount : null,
      min_amount: r.ruleStatus === 'ACTIVE' && (r.minSurchargeAmount ?? 0) > 0 ? r.minSurchargeAmount : null,
      unit: r.surchargeUnit,
      currency: r.currency,
      target_region: r.targetRegion,
      source_sheet_name: r.sourceSheetName,
      source_row_index: r.sourceRowIndex,
      notes: r.notes,
      rule_status: r.ruleStatus,
      is_ai_extracted: (r.notes || '').startsWith('[AI'),
    }));

    // Also include AI sheet-level summaries from ACTIVE batches when matching partner/sheet
    for (const b of activeBatches) {
      if (!b.parserVersion?.startsWith('{')) continue;
      try {
        const meta = JSON.parse(b.parserVersion) as {
          aiInsights?: Array<{
            sheet_name: string;
            dim_divisor_hint?: string | null;
            direction?: string;
            ai_notes?: string;
          }>;
        };
        for (const ins of meta.aiInsights || []) {
          if (
            sheetName?.trim() &&
            ins.sheet_name.trim().toLowerCase() !== sheetName.trim().toLowerCase()
          ) {
            continue;
          }
          if (!ins.ai_notes) continue;
          out.push({
            id: `ai-sheet-${b.id}-${ins.sheet_name}`,
            partner_id: b.receipt?.partnerId || '',
            category: 'AI_SHEET_NOTE',
            charge_scope: 'MANDATORY_BASELINE',
            title: `AI đọc Sheet ${ins.sheet_name}${ins.dim_divisor_hint ? ` (DIM ${ins.dim_divisor_hint})` : ''}`,
            amount: null,
            min_amount: null,
            unit: 'NOTE_ONLY',
            target_region: ins.direction || 'UNKNOWN',
            source_sheet_name: ins.sheet_name,
            source_row_index: null,
            notes: `[AI Rà Sheet] ${ins.ai_notes}`,
            rule_status: 'ACTIVE',
            is_ai_extracted: true,
          });
        }
      } catch {
        // Ignore non-JSON parserVersion
      }
    }

    return out;
  }

  async getCountryZones(country?: string, carrier?: string) {
    // Chỉ zone của bảng đang áp dụng, giống lúc tính giá; bảng chờ duyệt / đã thay thế xem ở màn Kiểm duyệt.
    const where: Record<string, unknown> = { receipt: { batches: { some: { batchStatus: 'ACTIVE' } } } };
    if (carrier) where.carrierCode = carrier.toUpperCase();
    if (country) where.countryName = { contains: country };

    const rows = await this.prisma.countryZoneMapping.findMany({
      where,
      take: 300,
      orderBy: [{ carrierCode: 'asc' }, { countryName: 'asc' }],
      include: { receipt: { select: { partnerName: true } } },
    });
    return rows.map(({ receipt, ...z }) => ({ ...z, partnerName: receipt.partnerName }));
  }

  async checkZipcode(zipcode: string) {
    const zipClean = zipcode.trim().padStart(5, '0');
    const rule = await this.prisma.surchargeRule.findFirst({
      where: {
        ruleCategory: 'REMOTE_ZIPCODE',
        zipcodePattern: zipClean,
      },
    });

    if (rule) {
      return {
        zipcode: zipClean,
        is_remote: true,
        zone_type: rule.zoneType || 'REMOTE',
        surcharge_amount: rule.surchargeAmount,
        partner_id: rule.partnerId,
      };
    }

    return {
      zipcode: zipClean,
      is_remote: false,
      zone_type: 'METRO',
      surcharge_amount: 0,
      partner_id: 'ALL',
    };
  }

  async getFuelSurcharges(partnerId?: string) {
    const where: Record<string, unknown> = { ruleCategory: 'FUEL_SURCHARGE' };
    if (partnerId?.trim()) where.partnerId = partnerId.trim().toUpperCase();

    const rules = await this.prisma.surchargeRule.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
    });

    return rules.map((r) => ({
      id: r.id,
      partner_id: r.partnerId,
      account_code: r.accountCode,
      service_code: r.serviceCode,
      target_region: r.targetRegion,
      surcharge_amount: r.surchargeAmount,
      surcharge_unit: r.surchargeUnit,
      combination_mode: r.combinationMode,
      rule_status: r.ruleStatus,
      version: r.version,
      superseded_by_id: r.supersededById,
      effective_from: r.effectiveFrom,
      effective_to: r.effectiveTo,
      confirmation_channel: r.confirmationChannel,
      confirmation_ref: r.confirmationRef,
      evidence_notes: r.evidenceNotes,
      verified_by: r.verifiedBy,
      verified_at: r.verifiedAt,
      activated_by: r.activatedBy,
      activated_at: r.activatedAt,
      created_at: r.createdAt,
    }));
  }

  private windowsOverlap(aFrom?: string | null, aTo?: string | null, bFrom?: string | null, bTo?: string | null): boolean {
    const startA = aFrom || '0000-01-01';
    const endA = aTo || '9999-12-31';
    const startB = bFrom || '0000-01-01';
    const endB = bTo || '9999-12-31';
    return startA <= endB && startB <= endA;
  }

  async createFuelSurcharge(dto: {
    partner_id: string;
    account_code?: string;
    service_code?: string;
    target_region: string;
    surcharge_amount: number;
    combination_mode?: 'UNRESOLVED' | 'OVERRIDE' | 'ADDITIVE' | 'EXCLUSIVE';
    effective_from?: string;
    effective_to?: string;
    confirmation_channel: 'FILE' | 'EMAIL' | 'ZALO' | 'NOTICE';
    confirmation_ref: string;
    evidence_notes?: string;
    verified_by?: string;
  }) {
    const partnerId = dto.partner_id.trim().toUpperCase();
    const accountCode = dto.account_code?.trim() || null;
    const serviceCode = dto.service_code?.trim() || null;
    const targetRegion = dto.target_region.trim().toUpperCase();
    const effFrom = dto.effective_from?.trim() || vnToday();
    const effTo = dto.effective_to?.trim() || null;

    const existingSameScope = await this.prisma.surchargeRule.findMany({
      where: {
        ruleCategory: 'FUEL_SURCHARGE',
        partnerId,
        accountCode,
        serviceCode,
        targetRegion,
        ruleStatus: { in: ['PENDING_REVIEW', 'APPROVED', 'ACTIVE'] },
      },
    });

    const overlap = existingSameScope.find((r) =>
      this.windowsOverlap(effFrom, effTo, r.effectiveFrom, r.effectiveTo),
    );
    if (overlap && overlap.ruleStatus !== 'ACTIVE') {
      throw new ConflictException(
        `Đã có quy tắc PPXD v${overlap.version} (${overlap.ruleStatus}) trùng phạm vi và chồng khoảng hiệu lực (${overlap.effectiveFrom || '—'} -> ${overlap.effectiveTo || '—'}).`,
      );
    }

    const maxVer = existingSameScope.reduce((m, r) => Math.max(m, r.version), 0);
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const id = uuidv4();

    const created = await this.prisma.surchargeRule.create({
      data: {
        id,
        partnerId,
        accountCode,
        serviceCode,
        ruleCategory: 'FUEL_SURCHARGE',
        chargeScope: 'MANDATORY_BASELINE',
        targetRegion,
        surchargeAmount: dto.surcharge_amount,
        surchargeUnit: 'PERCENT',
        combinationMode: dto.combination_mode || 'UNRESOLVED',
        ruleStatus: 'PENDING_REVIEW',
        version: maxVer + 1,
        effectiveFrom: effFrom,
        effectiveTo: effTo,
        confirmationChannel: dto.confirmation_channel,
        confirmationRef: dto.confirmation_ref.trim(),
        evidenceNotes: dto.evidence_notes?.trim() || null,
        verifiedBy: dto.verified_by?.trim() || null,
        createdAt: nowIso,
      },
    });

    return {
      id: created.id,
      version: created.version,
      rule_status: created.ruleStatus,
      message: `Đã tạo quy tắc PPXD v${created.version} (${created.surchargeAmount}%) ở trạng thái Chờ duyệt (chưa kích hoạt).`,
    };
  }

  async approveFuelSurcharge(id: string, actorName?: string) {
    const rule = await this.prisma.surchargeRule.findUnique({ where: { id } });
    if (!rule || rule.ruleCategory !== 'FUEL_SURCHARGE') {
      throw new NotFoundException('Không tìm thấy quy tắc PPXD.');
    }
    if (!['PENDING_REVIEW', 'HOLD'].includes(rule.ruleStatus)) {
      throw new ConflictException(`Quy tắc đang ở trạng thái ${rule.ruleStatus}, không thể phê duyệt.`);
    }

    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const actor = actorName?.trim() || 'Pricing Manager';
    await this.prisma.surchargeRule.update({
      where: { id },
      data: {
        ruleStatus: 'APPROVED',
        verifiedBy: actor,
        verifiedAt: nowIso,
      },
    });

    return {
      id,
      rule_status: 'APPROVED',
      message: `Đã phê duyệt dữ liệu PPXD v${rule.version} (Chờ kích hoạt).`,
    };
  }

  async activateFuelSurcharge(id: string, actorName?: string, supersedeRuleId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.surchargeRule.findUnique({ where: { id } });
      if (!rule || rule.ruleCategory !== 'FUEL_SURCHARGE') {
        throw new NotFoundException('Không tìm thấy quy tắc PPXD.');
      }
      if (rule.ruleStatus !== 'APPROVED') {
        throw new ConflictException(
          `Chỉ quy tắc đã duyệt mới được kích hoạt. Trạng thái hiện tại: ${batchStatusLabel(rule.ruleStatus)}.`,
        );
      }

      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const actor = actorName?.trim() || 'Pricing Director';

      // Supersede older ACTIVE rules with exact same scope
      const sameScopeActives = await tx.surchargeRule.findMany({
        where: {
          ruleCategory: 'FUEL_SURCHARGE',
          partnerId: rule.partnerId,
          accountCode: rule.accountCode,
          serviceCode: rule.serviceCode,
          targetRegion: rule.targetRegion,
          ruleStatus: 'ACTIVE',
          id: { not: id },
        },
      });
      const toSupersedeIds = sameScopeActives.map((r) => r.id);
      if (supersedeRuleId && !toSupersedeIds.includes(supersedeRuleId)) {
        // Chỉ thay được một PPXD đang dùng của cùng đối tác, không đụng phụ phí khác hay đối tác khác
        const target = supersedeRuleId === id ? null : await tx.surchargeRule.findUnique({ where: { id: supersedeRuleId } });
        if (!target || target.ruleCategory !== 'FUEL_SURCHARGE' || target.partnerId !== rule.partnerId || target.ruleStatus !== 'ACTIVE') {
          throw new BadRequestException('Quy tắc cần thay phải là PPXD đang dùng của cùng đối tác. Chưa đổi gì.');
        }
        toSupersedeIds.push(supersedeRuleId);
      }
      if (toSupersedeIds.length > 0) {
        await tx.surchargeRule.updateMany({
          where: { id: { in: toSupersedeIds } },
          data: { ruleStatus: 'SUPERSEDED', supersededById: id },
        });
      }

      await tx.surchargeRule.update({
        where: { id },
        data: {
          ruleStatus: 'ACTIVE',
          activatedBy: actor,
          activatedAt: nowIso,
        },
      });

      return {
        id,
        rule_status: 'ACTIVE',
        superseded_count: toSupersedeIds.length,
        message: `Đã kích hoạt PPXD v${rule.version} (${rule.surchargeAmount}%) cho phạm vi đã chọn.`,
      };
    });
  }

  async holdFuelSurcharge(id: string, actorName?: string) {
    const rule = await this.prisma.surchargeRule.findUnique({ where: { id } });
    if (!rule || rule.ruleCategory !== 'FUEL_SURCHARGE') {
      throw new NotFoundException('Không tìm thấy quy tắc PPXD.');
    }
    const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
    await this.prisma.surchargeRule.update({
      where: { id },
      data: {
        ruleStatus: 'HOLD',
        verifiedBy: actorName?.trim() || rule.verifiedBy || 'Pricing Reviewer',
        verifiedAt: nowIso,
      },
    });
    return { id, rule_status: 'HOLD', message: `Đã đưa quy tắc PPXD v${rule.version} vào trạng thái HOLD.` };
  }
}
