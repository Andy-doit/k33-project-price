import type { PrismaClient } from '@prisma/client';
import { ANSWER_REASON } from '@domain/edit-reason';
import { randomUUID as uuidv4 } from 'crypto';
import { computeBaselineAllin } from '@domain/baseline-allin';
import { parseViolationReasons } from '@domain/violation-reasons';
import { REVERT_PREFIX } from '@modules/skill/lib/ai-audit-revert';
import { withCarrySuffix, withoutCarrySuffix } from '@domain/carry-label';

/**
 * "Đọc lại file" xoá và tạo lại mọi dòng giá, phụ phí. Chỗ người dùng sửa tay và phụ phí đã duyệt
 * được ghi nhớ trước, rồi áp lại vào dòng mới — chỉ khi tìm đúng một dòng tương ứng và số đọc
 * từ file vẫn y như trước lúc sửa. Không khớp thì không đoán: liệt kê để người dùng sửa lại.
 */

const CARRY_REASON = 'Giữ chỗ sửa tay khi đọc lại file';

/** Dòng nhật ký do trả lời câu hỏi sinh ra: câu trả lời đã được trả lời lại riêng */
const ANSWER_REASON_PREFIXES = [...Object.values(ANSWER_REASON), REVERT_PREFIX];
const isManualLog = (reason: string | null) => !ANSWER_REASON_PREFIXES.some((p) => reason?.startsWith(p));

const ITEM_FIELDS = ['base_rate', 'fuel_status', 'fuel_rate_percent', 'vat_status', 'vat_rate_percent', 'footnote_text'] as const;
type ItemField = (typeof ITEM_FIELDS)[number];

interface ItemRow {
  id: string;
  sourceSheetName: string;
  sourceCellAddress: string;
  sourceRowIndex: number;
  serviceCode: string;
  regionCode: string;
  weightFrom: number;
  weightTo: number;
  rateUnit: string | null;
  baseRate: number;
  fuelStatus: string;
  fuelRatePercent: number | null;
  currency: string | null;
  vatStatus: string | null;
  vatRatePercent: number | null;
  footnoteText: string | null;
  ruleViolationReasons: string | null;
}

const itemKey = (i: ItemRow) =>
  [i.sourceSheetName, i.sourceCellAddress, i.serviceCode, i.regionCode, i.weightFrom, i.weightTo, i.rateUnit ?? ''].join('|');

/** Giá trị một trường của dòng giá, viết như nhật ký sửa ghi */
function itemValue(i: ItemRow, f: ItemField): string | null {
  switch (f) {
    case 'base_rate':
      return String(i.baseRate);
    case 'fuel_status':
      return i.fuelStatus;
    case 'fuel_rate_percent':
      return i.fuelRatePercent === null || i.fuelRatePercent === undefined ? null : String(i.fuelRatePercent);
    case 'vat_status':
      return i.vatStatus || 'UNKNOWN';
    case 'vat_rate_percent':
      return i.vatRatePercent === null || i.vatRatePercent === undefined ? null : String(i.vatRatePercent);
    case 'footnote_text':
      return i.footnoteText;
  }
}

interface ItemCarry {
  key: string;
  label: string;
  editor: string;
  /** trường → giá trị trước lần sửa tay đầu tiên */
  from: Partial<Record<ItemField, string | null>>;
  final: ItemRow;
}

interface RuleRow {
  id: string;
  sourceSheetName: string | null;
  sourceRowIndex: number | null;
  ruleCategory: string;
  chargeScope: string;
  commodityCode: string | null;
  commodityNameVi: string | null;
  targetRegion: string;
  serviceCode: string | null;
  zoneType: string | null;
  zipcodePattern: string | null;
  surchargeAmount: number;
  surchargeUnit: string;
  currency: string;
  minSurchargeAmount: number | null;
  tiersJson: string | null;
  ruleStatus: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  evidenceNotes: string | null;
}

// Phí ảnh người duyệt đã đổi thành "cộng mọi lô" (N64): lần đọc mới vẫn ra loại hàng, coi là cùng một khoản
const readCategory = (r: RuleRow) =>
  r.ruleCategory === 'MANDATORY_FEE' && r.commodityCode?.startsWith('IMG_') ? 'COMMODITY' : r.ruleCategory;

const ruleKey = (r: RuleRow) =>
  [
    r.sourceSheetName ?? '',
    r.sourceRowIndex ?? '',
    readCategory(r),
    r.commodityCode ?? '',
    r.commodityNameVi ?? '',
    r.targetRegion,
    r.serviceCode ?? '',
    r.zoneType ?? '',
    r.zipcodePattern ?? '',
  ].join('|');

const ruleLabel = (r: RuleRow) =>
  `phụ phí "${r.commodityNameVi || r.commodityCode || r.ruleCategory}"${r.sourceSheetName ? ` (sheet ${r.sourceSheetName}${r.sourceRowIndex ? `, dòng ${r.sourceRowIndex}` : ''})` : ''}`;

export interface ManualEditsSnapshot {
  items: ItemCarry[];
  rules: RuleRow[];
  /** khoá trùng ở bản cũ: không biết dòng nào là dòng nào */
  ambiguousItemKeys: string[];
  ambiguousRuleKeys: string[];
}

export interface CarryResult {
  kept: number;
  skipped: string[];
}

function countKeys<T>(rows: T[], key: (r: T) => string) {
  const n = new Map<string, number>();
  for (const r of rows) n.set(key(r), (n.get(key(r)) ?? 0) + 1);
  return n;
}

const ITEM_SELECT = {
  id: true,
  currency: true,
  sourceSheetName: true,
  sourceCellAddress: true,
  sourceRowIndex: true,
  serviceCode: true,
  regionCode: true,
  weightFrom: true,
  weightTo: true,
  rateUnit: true,
  baseRate: true,
  fuelStatus: true,
  fuelRatePercent: true,
  vatStatus: true,
  vatRatePercent: true,
  footnoteText: true,
  ruleViolationReasons: true,
} as const;

/** Ghi nhớ chỗ sửa tay và phụ phí đã duyệt, trước khi đọc lại xoá chúng */
export async function captureManualEdits(prisma: PrismaClient, batchId: string, receiptId: string): Promise<ManualEditsSnapshot> {
  const logs = await prisma.candidateEditLog.findMany({ where: { batchId }, orderBy: { editedAt: 'asc' } });
  const manual = logs.filter((l) => isManualLog(l.reason) && (ITEM_FIELDS as readonly string[]).includes(l.fieldName));
  const itemIds = [...new Set(manual.map((l) => l.itemId))];

  const allItems = (await prisma.candidateItem.findMany({ where: { batchId }, select: ITEM_SELECT })) as ItemRow[];
  const keyCount = countKeys(allItems, itemKey);
  const byId = new Map(allItems.map((i) => [i.id, i]));

  const items: ItemCarry[] = [];
  for (const id of itemIds) {
    const final = byId.get(id);
    if (!final) continue;
    const own = manual.filter((l) => l.itemId === id);
    const from: ItemCarry['from'] = {};
    for (const l of own) {
      const f = l.fieldName as ItemField;
      if (!(f in from)) from[f] = l.oldValue;
    }
    items.push({
      key: itemKey(final),
      label: `giá dòng ${final.sourceRowIndex} sheet ${final.sourceSheetName}`,
      editor: withoutCarrySuffix(own[own.length - 1].editedBy),
      from,
      final,
    });
  }

  const allRules = (await prisma.surchargeRule.findMany({ where: { receiptId } })) as RuleRow[];
  const ruleCount = countKeys(allRules, ruleKey);
  const rules = allRules.filter((r) => r.verifiedBy);

  return {
    items,
    rules,
    ambiguousItemKeys: [...keyCount].filter(([, n]) => n > 1).map(([k]) => k),
    ambiguousRuleKeys: [...ruleCount].filter(([, n]) => n > 1).map(([k]) => k),
  };
}

/** "[Tên 2026-12-22 10:00:00: số 100 → 300000; đơn vị A → B]" → số trước lần sửa đầu tiên của mỗi trường */
function firstRuleEditFrom(evidence: string | null) {
  const from: Record<string, string> = {};
  let tiers = false;
  for (const tag of (evidence ?? '').matchAll(/\[[^\]]*?\d{2}:\d{2}:\d{2}: ([^\]]*)\]/g)) {
    for (const part of tag[1].split('; ')) {
      if (part === 'sửa số theo bậc') tiers = true;
      const m = part.match(/^(số|đơn vị|tiền tệ|tối thiểu) (.*) → /);
      if (m && !(m[1] in from)) from[m[1]] = m[2];
    }
  }
  return { from, tiers };
}

/** Áp lại sau khi đọc xong và đã trả lời lại các câu hỏi */
export async function replayManualEdits(
  prisma: PrismaClient,
  batchId: string,
  receiptId: string,
  snap: ManualEditsSnapshot,
): Promise<CarryResult> {
  const result: CarryResult = { kept: 0, skipped: [] };
  if (snap.items.length === 0 && snap.rules.length === 0) return result;
  const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);

  if (snap.items.length > 0) {
    const fresh = (await prisma.candidateItem.findMany({ where: { batchId }, select: ITEM_SELECT })) as ItemRow[];
    const freshCount = countKeys(fresh, itemKey);
    const freshByKey = new Map(fresh.map((i) => [itemKey(i), i]));

    for (const carry of snap.items) {
      const target = freshByKey.get(carry.key);
      if (!target || freshCount.get(carry.key) !== 1 || snap.ambiguousItemKeys.includes(carry.key)) {
        result.skipped.push(`${carry.label}: lần đọc mới không còn đúng một dòng tương ứng`);
        continue;
      }
      const data: Record<string, unknown> = {};
      const logs: { field: ItemField; old: string | null; next: string | null }[] = [];
      const changed: ItemField[] = [];
      const mismatched: ItemField[] = [];
      for (const f of Object.keys(carry.from) as ItemField[]) {
        const want = itemValue(carry.final, f);
        const now = itemValue(target, f);
        if (now === want) continue;
        if (now !== carry.from[f]) {
          mismatched.push(f);
          continue;
        }
        changed.push(f);
        logs.push({ field: f, old: now, next: want });
      }
      if (mismatched.length > 0) {
        result.skipped.push(`${carry.label}: file đọc ra số khác lúc sửa (${mismatched.join(', ')})`);
      }
      if (changed.length === 0) {
        if (mismatched.length === 0) result.kept += 1;
        continue;
      }
      const f = carry.final;
      if (changed.includes('base_rate')) data.baseRate = f.baseRate;
      if (changed.includes('fuel_status') || changed.includes('fuel_rate_percent')) {
        data.fuelStatus = f.fuelStatus;
        data.fuelRatePercent = f.fuelRatePercent;
      }
      if (changed.includes('vat_status') || changed.includes('vat_rate_percent')) {
        data.vatStatus = f.vatStatus;
        data.vatRatePercent = f.vatRatePercent;
      }
      if (changed.includes('footnote_text')) data.footnoteText = f.footnoteText;

      const fuelStatus = (data.fuelStatus as string | undefined) ?? target.fuelStatus;
      const vatStatus = (data.vatStatus as string | null | undefined) ?? target.vatStatus ?? 'UNKNOWN';
      // Giữ các cảnh báo khác của dòng; chỉ tính lại hai cảnh báo PPXD / VAT
      const reasons = parseViolationReasons(target.ruleViolationReasons).filter(
        (r) => r !== 'UNKNOWN_FUEL_SURCHARGE' && r !== 'UNKNOWN_VAT',
      );
      if (fuelStatus === 'UNKNOWN') reasons.push('UNKNOWN_FUEL_SURCHARGE');
      if ((vatStatus || 'UNKNOWN') === 'UNKNOWN') reasons.push('UNKNOWN_VAT');
      data.ruleViolationReasons = JSON.stringify(reasons);
      data.ruleCheckStatus = reasons.length > 0 ? 'WARNING' : 'VALID';
      data.baselineAllinRate = computeBaselineAllin(
        (data.baseRate as number | undefined) ?? target.baseRate,
        fuelStatus,
        data.fuelRatePercent !== undefined ? (data.fuelRatePercent as number | null) : target.fuelRatePercent,
        (data.currency as string | undefined) ?? target.currency,
      );

      await prisma.$transaction([
        prisma.candidateItem.update({ where: { id: target.id }, data }),
        prisma.candidateEditLog.createMany({
          data: logs.map((l) => ({
            id: uuidv4(),
            itemId: target.id,
            batchId,
            editedBy: withCarrySuffix(carry.editor),
            fieldName: l.field,
            oldValue: l.old,
            newValue: l.next,
            reason: CARRY_REASON,
            editedAt: nowIso,
          })),
        }),
      ]);
      if (mismatched.length === 0) result.kept += 1;
    }
  }

  if (snap.rules.length > 0) {
    const fresh = (await prisma.surchargeRule.findMany({ where: { receiptId } })) as RuleRow[];
    const freshCount = countKeys(fresh, ruleKey);
    const freshByKey = new Map(fresh.map((r) => [ruleKey(r), r]));

    for (const old of snap.rules) {
      const key = ruleKey(old);
      const target = freshByKey.get(key);
      if (!target || freshCount.get(key) !== 1 || snap.ambiguousRuleKeys.includes(key)) {
        result.skipped.push(`${ruleLabel(old)}: lần đọc mới không còn đúng một khoản tương ứng`);
        continue;
      }
      const { from, tiers } = firstRuleEditFrom(old.evidenceNotes);
      const diffs: { name: string; now: string; explained: boolean }[] = [
        { name: 'số', now: String(target.surchargeAmount), explained: false, same: target.surchargeAmount === old.surchargeAmount },
        { name: 'đơn vị', now: target.surchargeUnit, explained: false, same: target.surchargeUnit === old.surchargeUnit },
        { name: 'tiền tệ', now: target.currency, explained: false, same: target.currency === old.currency },
        {
          name: 'tối thiểu',
          now: target.minSurchargeAmount === null ? 'trống' : String(target.minSurchargeAmount),
          explained: false,
          same: target.minSurchargeAmount === old.minSurchargeAmount,
        },
      ]
        .filter((d) => !d.same)
        .map((d) => ({ name: d.name, now: d.now, explained: from[d.name] === d.now }));
      // Số theo bậc: không lưu bậc gốc nên không đối chiếu được — phải sửa lại
      const tiersDiffer = (target.tiersJson ?? '') !== (old.tiersJson ?? '');
      const unexplained = diffs.filter((d) => !d.explained).map((d) => d.name);
      if (tiersDiffer) unexplained.push(tiers ? 'số theo bậc (đã sửa tay)' : 'số theo bậc');
      if (unexplained.length > 0) {
        result.skipped.push(`${ruleLabel(old)}: file đọc ra ${unexplained.join(', ')} khác lúc duyệt/sửa`);
        continue;
      }
      const sameReview =
        target.ruleStatus === old.ruleStatus &&
        target.verifiedBy === old.verifiedBy &&
        target.ruleCategory === old.ruleCategory &&
        diffs.length === 0;
      if (!sameReview) {
        await prisma.surchargeRule.update({
          where: { id: target.id },
          data: {
            surchargeAmount: old.surchargeAmount,
            surchargeUnit: old.surchargeUnit,
            currency: old.currency,
            minSurchargeAmount: old.minSurchargeAmount,
            ruleCategory: old.ruleCategory,
            chargeScope: old.chargeScope,
            ruleStatus: old.ruleStatus,
            verifiedBy: withCarrySuffix(old.verifiedBy ?? ''),
            verifiedAt: old.verifiedAt,
            evidenceNotes: old.evidenceNotes,
          },
        });
      }
      result.kept += 1;
    }
  }

  if (result.kept > 0) {
    const [valid, warning, error] = await Promise.all(
      ['VALID', 'WARNING', 'ERROR'].map((s) => prisma.candidateItem.count({ where: { batchId, ruleCheckStatus: s } })),
    );
    await prisma.candidateBatch.update({
      where: { id: batchId },
      data: { validRowsCount: valid, warningRowsCount: warning, errorRowsCount: error },
    });
  }
  return result;
}

/** Câu báo kèm thông báo đọc lại */
export function carryMessage(r: CarryResult): string | null {
  if (r.kept === 0 && r.skipped.length === 0) return null;
  const parts: string[] = [];
  if (r.kept > 0) parts.push(`Đã giữ ${r.kept} chỗ sửa tay / phụ phí đã duyệt từ lần đọc trước.`);
  if (r.skipped.length > 0) {
    const shown = r.skipped.slice(0, 5).join('; ');
    const more = r.skipped.length > 5 ? ` và ${r.skipped.length - 5} chỗ khác` : '';
    parts.push(`${r.skipped.length} chỗ KHÔNG áp lại được, cần xem và sửa lại: ${shown}${more}.`);
  }
  return parts.join(' ');
}

/**
 * Gộp bản ghi nhớ của lần đọc lại trước bị đứt (dữ liệu cũ đã xoá) với bản vừa ghi nhớ:
 * cùng một dòng / khoản thì lấy bản mới (người dùng sửa sau lần đứt).
 */
export function mergeSnapshots(older: ManualEditsSnapshot, newer: ManualEditsSnapshot): ManualEditsSnapshot {
  const itemKeys = new Set(newer.items.map((i) => i.key));
  const ruleKeys = new Set(newer.rules.map(ruleKey));
  return {
    items: [...older.items.filter((i) => !itemKeys.has(i.key)), ...newer.items],
    rules: [...older.rules.filter((r) => !ruleKeys.has(ruleKey(r))), ...newer.rules],
    ambiguousItemKeys: [...new Set([...older.ambiguousItemKeys, ...newer.ambiguousItemKeys])],
    ambiguousRuleKeys: [...new Set([...older.ambiguousRuleKeys, ...newer.ambiguousRuleKeys])],
  };
}
