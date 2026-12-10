import { SkillContext } from './context';
import { PartnerSkillDto, SkillDefaults, SkillSheetOverride, SkillSurchargeTemplate, SkillQaEntry } from '../skill.types';

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeSheetKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function mapSkillToDto(ctx: SkillContext, row: {
  id: string;
  partnerId: string;
  partnerName: string;
  skillCode: string;
  version: number;
  status: string;
  sourceBatchId: string | null;
  sheetSignatureJson: string;
  defaultsJson: string;
  sheetOverridesJson: string;
  surchargeTemplatesJson: string;
  qaHistoryJson: string;
  skillMarkdown: string;
  appliedCount: number;
  lastAppliedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}): PartnerSkillDto {
  return {
    id: row.id,
    partner_id: row.partnerId,
    partner_name: row.partnerName,
    skill_code: row.skillCode,
    version: row.version,
    status: (row.status as PartnerSkillDto['status']) || 'ACTIVE',
    source_batch_id: row.sourceBatchId,
    sheet_signature: safeJsonParse<string[]>(row.sheetSignatureJson, []),
    defaults: safeJsonParse<SkillDefaults>(row.defaultsJson, {
      vatStatus: 'UNKNOWN',
      vatRatePercent: null,
      fuelStatus: 'UNKNOWN',
      fuelRatePercent: null,
      currency: 'VND',
      dimDivisor: 5000,
    }),
    sheet_overrides: safeJsonParse<SkillSheetOverride[]>(row.sheetOverridesJson, []),
    surcharge_templates: safeJsonParse<SkillSurchargeTemplate[]>(row.surchargeTemplatesJson, []),
    qa_history: safeJsonParse<SkillQaEntry[]>(row.qaHistoryJson, []),
    skill_markdown: row.skillMarkdown,
    applied_count: row.appliedCount,
    last_applied_at: row.lastAppliedAt,
    created_by: row.createdBy,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}
