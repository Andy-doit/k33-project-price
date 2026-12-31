import { normalizeSheetKey } from './shared';
import type { SkillQaEntry, SkillSheetOverride, SkillSurchargeTemplate } from '../skill.types';

/** Các phần của một ghi nhớ đại lý được gộp khi ghi nhớ mới thay ghi nhớ đang dùng */
export interface SkillMemoryParts {
  sheetSignature: string[];
  sheetOverrides: SkillSheetOverride[];
  surchargeTemplates: SkillSurchargeTemplate[];
  qaHistory: SkillQaEntry[];
}

export interface MergedSkillMemory extends SkillMemoryParts {
  /** Tên sheet lấy từ ghi nhớ cũ vì bảng vừa duyệt không có sheet đó */
  keptSheets: string[];
}

/**
 * N63: một đại lý gửi nhiều file (bảng HCM, bảng HN, ảnh từng nước) nhưng chỉ có một ghi nhớ đang dùng.
 * Duyệt file sau thì ghi nhớ mới lấy phần của các sheet có trong file đó (file mới thắng), còn sheet
 * không có trong file đó thì giữ nguyên phần của ghi nhớ đang dùng.
 * Mục không gắn sheet (câu hỏi cả bảng) chỉ giữ khi có khóa nhớ mà ghi nhớ mới không có: khóa là nội dung
 * câu, nên mục cũ chỉ được áp khi file sau có đúng câu đó.
 * Mỗi mục giữ lại ghi `keptFrom` = mã ghi nhớ nơi nó được học, để màn hình nói rõ nguồn.
 */
export function mergeSkillMemory(newer: SkillMemoryParts, older: SkillMemoryParts, olderSkillCode: string): MergedSkillMemory {
  const sheetKey = (name: string | null | undefined) => normalizeSheetKey(name || '');
  const newSheets = new Set(
    [...newer.sheetSignature, ...newer.sheetOverrides.map((o) => o.sheetName)].map(sheetKey).filter((k) => k.length > 0),
  );
  const newTemplateKeys = new Set(newer.surchargeTemplates.flatMap((t) => (t.sourceKey ? [t.sourceKey] : [])));
  const newAnswerKeys = new Set(newer.qaHistory.flatMap((q) => (q.memoryKey ? [q.memoryKey] : [])));

  const keeps = (sheet: string | null | undefined, memoryKey: string | undefined, newKeys: Set<string>) => {
    if (memoryKey && newKeys.has(memoryKey)) return false;
    const key = sheetKey(sheet);
    return key ? !newSheets.has(key) : Boolean(memoryKey);
  };
  const origin = <T extends { keptFrom?: string }>(entry: T): T => ({ ...entry, keptFrom: entry.keptFrom ?? olderSkillCode });

  // Dòng PPXD/VAT của sheet luôn gắn tên sheet: chỉ giữ sheet mà bảng mới không có
  const keptOverrides = older.sheetOverrides.filter((o) => sheetKey(o.sheetName) && !newSheets.has(sheetKey(o.sheetName))).map(origin);
  const keptTemplates = older.surchargeTemplates.filter((t) => keeps(t.sourceSheetName, t.sourceKey, newTemplateKeys)).map(origin);
  const keptAnswers = older.qaHistory.filter((q) => keeps(q.targetSheet, q.memoryKey, newAnswerKeys)).map(origin);

  const keptSheets: string[] = [];
  const seen = new Set(newSheets);
  for (const name of [...older.sheetSignature, ...keptOverrides.map((o) => o.sheetName)]) {
    const key = sheetKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keptSheets.push(name.trim());
  }

  return {
    sheetSignature: [...newer.sheetSignature, ...keptSheets],
    sheetOverrides: [...newer.sheetOverrides, ...keptOverrides],
    surchargeTemplates: [...newer.surchargeTemplates, ...keptTemplates],
    qaHistory: [...newer.qaHistory, ...keptAnswers],
    keptSheets,
  };
}
