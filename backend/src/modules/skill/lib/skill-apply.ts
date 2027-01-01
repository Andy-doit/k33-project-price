import { SkillContext } from './context';
import { FileParseOutput } from '@modules/parser/parser.dispatcher';
import { SkillAutoApplyResult, SkillSheetOverride, SkillSurchargeTemplate } from '../skill.types';
import { safeJsonParse, normalizeSheetKey } from './shared';
import { memoryCategory, remoteGroupKeys, remoteGroupId, ruleMemoryKey } from '../rule-memory';

/** Câu Ops đọc ở "Câu đã trả lời": chữ thay mã EXCL/INCLUDED, phần trăm kiểu Việt (22,5%) */
function filledText(name: 'PPXD' | 'VAT', status: string, pct: number | null | undefined): string {
  if (status === 'INCLUDED') return `giá đã gồm ${name}`;
  if (status === 'EXCL') return pct !== null && pct !== undefined ? `cộng ${name} ${pct.toLocaleString('vi-VN')}%` : `chưa gồm ${name}`;
  return `${name} ${status}`;
}

export async function findActiveSkillForPartner(ctx: SkillContext, partnerId: string) {
  return ctx.prisma.partnerSkill.findFirst({
    where: { partnerId, status: 'ACTIVE' },
    orderBy: { version: 'desc' },
  });
}

export async function applySkillToParsedData(ctx: SkillContext, 
  skillId: string,
  parseOutput: FileParseOutput,
): Promise<SkillAutoApplyResult | null> {
  const skill = await ctx.prisma.partnerSkill.findUnique({ where: { id: skillId } });
  if (!skill || skill.status !== 'ACTIVE') return null;

  const overrides = safeJsonParse<SkillSheetOverride[]>(skill.sheetOverridesJson, []);
  const overrideMap = new Map(overrides.map((o) => [normalizeSheetKey(o.sheetName), o]));
  const surchargeTemplates = safeJsonParse<SkillSurchargeTemplate[]>(
    skill.surchargeTemplatesJson,
    [],
  );

  let itemsAutoFilled = 0;
  const autoResolvedMap = new Map<
    string,
    SkillAutoApplyResult['autoResolvedEntries'][number]
  >();

  for (const item of parseOutput.items) {
    const sheetName = item.sourceSheetOrPage || 'DEFAULT';
    const ov = overrideMap.get(normalizeSheetKey(sheetName));
    // Chỉ dùng lại giá trị đã biết của đúng sheet này; sheet mới vẫn là "chưa rõ"
    const targetFuel = ov?.fuelStatus;
    const targetFuelPct = ov?.fuelRatePercent;
    const targetVat = ov?.vatStatus;
    const targetVatPct = ov?.vatRatePercent;

    let touched = false;
    const fuelNeedsFill =
      item.fuelStatus === 'UNKNOWN' ||
      (item.fuelStatus === 'EXCL' &&
        (item.fuelRatePercent === null || item.fuelRatePercent === undefined));
    if (fuelNeedsFill && targetFuel && targetFuel !== 'UNKNOWN') {
      item.fuelStatus = targetFuel;
      item.fuelRatePercent = targetFuel === 'INCLUDED' ? 0 : targetFuelPct;
      touched = true;
      autoResolvedMap.set(`SHEET_FUEL:${sheetName}`, {
        questionKey: `SHEET_FUEL:${sheetName}`,
        category: 'FUEL',
        targetSheet: sheetName,
        questionVi: `Sheet "${sheetName}" — PPXD`,
        answerSummary: `Ghi nhớ ${skill.skillCode} tự điền: ${filledText('PPXD', targetFuel, item.fuelRatePercent)}`,
        payload: { fuel_status: targetFuel, fuel_rate_percent: item.fuelRatePercent },
      });
    }

    const vatNeedsFill =
      item.vatStatus === 'UNKNOWN' ||
      !item.vatStatus ||
      (item.vatStatus === 'EXCL' &&
        (item.vatRatePercent === null || item.vatRatePercent === undefined));
    if (vatNeedsFill && targetVat && targetVat !== 'UNKNOWN') {
      item.vatStatus = targetVat;
      item.vatRatePercent = targetVat === 'INCLUDED' ? 0 : targetVatPct;
      touched = true;
      autoResolvedMap.set(`SHEET_VAT:${sheetName}`, {
        questionKey: `SHEET_VAT:${sheetName}`,
        category: 'VAT',
        targetSheet: sheetName,
        questionVi: `Sheet "${sheetName}" — VAT`,
        answerSummary: `Ghi nhớ ${skill.skillCode} tự điền: ${filledText('VAT', targetVat, item.vatRatePercent)}`,
        payload: { vat_status: targetVat, vat_rate_percent: item.vatRatePercent },
      });
    }

    if (touched) itemsAutoFilled += 1;
  }

  // Câu hỏi của file mới phải được trả lời lại: cùng tên không có nghĩa cùng nội dung.
  let surchargesAutoFilled = 0;
  // Tra bảng thay vì dò từng mẫu: file có hàng chục nghìn dòng mã vùng
  const templateKey = (category: string, sheet: string, name: string) =>
    [category, normalizeSheetKey(sheet), name.trim().toLowerCase()].join('|');
  const templateByKey = new Map<string, SkillSurchargeTemplate>();
  for (const t of surchargeTemplates) {
    if (!t.sourceSheetName || !t.commodityNameVi) continue;
    const key = templateKey(memoryCategory(t), t.sourceSheetName, t.commodityNameVi);
    if (!templateByKey.has(key)) templateByKey.set(key, t);
  }
  // Cùng một khóa mà hai quyết định khác nhau thì không tự chọn
  const decisions = new Map<string, SkillSurchargeTemplate | null>();
  for (const t of surchargeTemplates) {
    if (!t.sourceKey) continue;
    const seen = decisions.get(t.sourceKey);
    if (seen === undefined) decisions.set(t.sourceKey, t);
    else if (seen && ((seen.ruleStatus === 'HOLD') !== (t.ruleStatus === 'HOLD') || seen.ruleCategory !== t.ruleCategory)) {
      decisions.set(t.sourceKey, null);
    }
  }
  const remoteKeys = remoteGroupKeys(parseOutput.surcharges);
  let decisionsReused = 0;
  // Dòng mã ZIP vùng xa đếm riêng theo nhóm: một nhóm có thể có hàng nghìn mã
  let zipRowsReused = 0;
  const zipGroupsReused = new Set<string>();
  for (const sur of parseOutput.surcharges) {
    const key = sur.ruleCategory === 'REMOTE_ZIPCODE' ? remoteKeys.get(remoteGroupId(sur))?.key : ruleMemoryKey(sur);
    const decided = key ? decisions.get(key) : undefined;
    if (decided) {
      const ruleStatus = decided.ruleStatus === 'HOLD' ? 'HOLD' : 'APPROVED';
      // Quy tắc chưa có công thức thì không bao giờ được tự áp dụng
      if (ruleStatus === 'HOLD' || sur.ruleCategory !== 'UNSUPPORTED_RULE') {
        sur.carriedDecision = { ruleStatus, verifiedBy: `${decided.verifiedBy} · theo ${skill.skillCode}` };
        // Lần trước người duyệt đổi phí ảnh này thành cộng mọi lô: giữ cách cộng đó, không để lại thành loại hàng tùy chọn
        const chargesAll =
          ruleStatus === 'APPROVED' && decided.ruleCategory === 'MANDATORY_FEE' && sur.ruleCategory === 'COMMODITY' &&
          Boolean(sur.commodityCode?.startsWith('IMG_'));
        if (chargesAll) {
          sur.ruleCategory = 'MANDATORY_FEE';
          sur.chargeScope = 'MANDATORY_BASELINE';
        }
        if (sur.ruleCategory !== 'REMOTE_ZIPCODE') {
          sur.notes = `${sur.notes || ''} [Áp từ ${skill.skillCode}: câu và số tiền giữ nguyên, lần trước ${ruleStatus === 'HOLD' ? 'giữ' : 'đã duyệt'}${chargesAll ? ', cộng cho mọi lô của bảng' : ''}]`.trim();
        }
        if (sur.ruleCategory === 'REMOTE_ZIPCODE') {
          zipRowsReused += 1;
          zipGroupsReused.add(key!);
        } else decisionsReused += 1;
        continue;
      }
    }
    const matched =
      sur.sourceSheetName && sur.commodityNameVi
        ? templateByKey.get(templateKey(memoryCategory(sur), sur.sourceSheetName, sur.commodityNameVi))
        : undefined;
    if (!matched) continue;
    // Trùng tên nhưng nội dung đã khác: chỉ gợi ý, người duyệt phải xem lại
    sur.notes = `${sur.notes || ''} [Lần trước: ${matched.surchargeAmount} ${matched.surchargeUnit} · ${matched.ruleStatus}]`.trim();
    surchargesAutoFilled += 1;
  }

  const nowIso = new Date().toISOString();
  await ctx.prisma.partnerSkill.update({
    where: { id: skill.id },
    data: {
      appliedCount: { increment: 1 },
      lastAppliedAt: nowIso,
    },
  });

  const autoResolvedEntries = Array.from(autoResolvedMap.values());
  return {
    skillId: skill.id,
    skillCode: skill.skillCode,
    version: skill.version,
    itemsAutoFilled,
    surchargesAutoFilled,
    autoResolvedEntries,
    summaryVi: `Đã áp dụng ${skill.skillCode}: tự điền ${itemsAutoFilled} dòng cước; ${surchargesAutoFilled} phụ phí có gợi ý từ lần trước, vẫn phải duyệt; ${decisionsReused} phụ phí giữ nguyên nội dung nên áp lại quyết định cũ${zipRowsReused > 0 ? `; ${zipGroupsReused.size} nhóm vùng xa (${zipRowsReused.toLocaleString('vi-VN')} mã ZIP) áp lại quyết định cũ` : ''}.`,
  };
}
