'use client';

import { SegmentedControl } from '@radix-ui/themes';
import { Button } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Download,
  CheckCircle2,
  Archive,
  Trash2,
  Copy,
  Wand2,
} from 'lucide-react';
import {
  usePartnerSkills,
  useUpdateSkillStatusMutation,
  useDeleteSkillMutation,
} from '@/hooks/usePricingQueries';
import type { PartnerSkillItem, ToastNotice } from '@/types/pricing';
import { formatDateTime } from '@/lib/datetime';
import { formatFuelStatus, formatVatStatus } from '@/lib/labels';
import { formatPercent } from '@/lib/money';
import { useConfirm } from '@/components/blocks/ConfirmDialog';

interface PartnerSkillsTabProps {
  onNotify: (notice: ToastNotice) => void;
  initialSelectedSkillId?: string;
}

const SKILL_STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Đang dùng',
  DRAFT: 'Nháp, chưa dùng',
  ARCHIVED: 'Đã lưu trữ',
};

/**
 * Ghi nhớ chỉ giữ câu PPXD/VAT người duyệt đã trả lời. "UNKNOWN" ở đây là không có gì để nhớ (file ghi rõ sẵn,
 * hoặc chưa ai trả lời), không phải "chưa rõ": file sau vẫn đọc PPXD/VAT theo chính file đó.
 */
const NOT_REMEMBERED = 'Không ghi nhớ, đọc theo file';
/** Mã ghi nhớ "SKILL_…_V3" thành "bản 3" cho người đọc; mã lạ thì giữ nguyên */
function keptFromText(code: string): string {
  const version = /_V(\d+)$/.exec(code)?.[1];
  return `Giữ từ ${version ? `bản ${version}` : code}`;
}
function rememberedText(status: string, label: string, rate: number | null): string {
  if (status === 'UNKNOWN') return NOT_REMEMBERED;
  return rate !== null ? `${label} (${formatPercent(rate)})` : label;
}
/** Mặc định chỉ có khi mọi sheet giống nhau; sheet khác nhau thì nói rõ là xem từng sheet */
function defaultText(status: string, label: string, rate: number | null, sheetStatuses: string[]): string {
  if (status === 'UNKNOWN' && sheetStatuses.some((s) => s !== 'UNKNOWN')) return 'Khác nhau theo sheet (xem bảng dưới)';
  return rememberedText(status, label, rate);
}

export function PartnerSkillsTab({ onNotify, initialSelectedSkillId }: PartnerSkillsTabProps) {
  const { data: skills = [], isLoading } = usePartnerSkills();
  const updateStatusMut = useUpdateSkillStatusMutation();
  const deleteMut = useDeleteSkillMutation();
  const confirm = useConfirm();

  const [selectedId, setSelectedId] = useState<string>(initialSelectedSkillId || '');
  const [viewMode, setViewMode] = useState<'summary' | 'md' | 'json'>('summary');

  useEffect(() => {
    if (initialSelectedSkillId) {
      setSelectedId(initialSelectedSkillId);
    } else if (!selectedId && skills.length > 0) {
      setSelectedId(skills[0].id);
    }
  }, [initialSelectedSkillId, selectedId, skills]);

  const selectedSkill: PartnerSkillItem | undefined =
    skills.find((s) => s.id === selectedId) || skills[0];

  const handleToggleStatus = async (skill: PartnerSkillItem) => {
    const nextStatus = skill.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    try {
      await updateStatusMut.mutateAsync({ skillId: skill.id, status: nextStatus });
      onNotify({
        type: 'success',
        message: `Đã chuyển ${skill.skill_code} sang "${SKILL_STATUS_LABEL[nextStatus]}".`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        message: err instanceof Error ? err.message : 'Chưa đổi được trạng thái ghi nhớ.',
      });
    }
  };

  const handleDelete = async (skill: PartnerSkillItem) => {
    // Máy chủ xoá hẳn (không lưu trữ), nút lại nằm ngay cạnh "Lưu trữ": hỏi lại trước khi xoá
    const question =
      skill.status === 'ACTIVE'
        ? `Xóa hẳn ghi nhớ ${skill.skill_code}? Xóa rồi không khôi phục được. Nếu chỉ muốn tạm ngừng dùng, bấm "Lưu trữ".`
        : `Xóa hẳn ghi nhớ ${skill.skill_code}? Xóa rồi không khôi phục được.`;
    if (!(await confirm(question, { title: 'Xóa ghi nhớ của đại lý', confirmLabel: 'Xóa hẳn', danger: true }))) return;
    try {
      await deleteMut.mutateAsync(skill.id);
      if (selectedId === skill.id) setSelectedId('');
      onNotify({ type: 'success', message: `Đã xóa ghi nhớ ${skill.skill_code}.` });
    } catch (err) {
      onNotify({
        type: 'error',
        message: err instanceof Error ? err.message : 'Chưa xóa được ghi nhớ.',
      });
    }
  };

  const handleCopyContent = async () => {
    if (!selectedSkill) return;
    const content =
      viewMode === 'md'
        ? selectedSkill.skill_markdown
        : JSON.stringify(
            {
              skill_code: selectedSkill.skill_code,
              version: selectedSkill.version,
              partner_id: selectedSkill.partner_id,
              partner_name: selectedSkill.partner_name,
              sheet_signature: selectedSkill.sheet_signature,
              defaults: selectedSkill.defaults,
              sheet_overrides: selectedSkill.sheet_overrides,
              surcharge_templates: selectedSkill.surcharge_templates,
              qa_history: selectedSkill.qa_history,
            },
            null,
            2,
          );
    try {
      await navigator.clipboard.writeText(content);
      onNotify({
        type: 'success',
        message: `Đã copy nội dung ${viewMode.toUpperCase()} của ${selectedSkill.skill_code}.`,
      });
    } catch {
      onNotify({ type: 'error', message: 'Không thể copy vào clipboard.' });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left list */}
      <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Ghi nhớ của từng đại lý ({skills.length})
            </h2>
          </div>
        </div>

        {isLoading ? (
          <div role="status" className="p-6 text-center text-xs text-slate-500">Đang tải danh sách ghi nhớ…</div>
        ) : skills.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 space-y-2">
            <Wand2 className="h-8 w-8 text-slate-300 mx-auto" />
            <p>Chưa có ghi nhớ nào.</p>
            <p>
              Trả lời câu hỏi của một bảng giá rồi bấm <strong>Duyệt &amp; áp dụng</strong>: hệ thống tự ghi nhớ
              các câu đã chốt của đại lý đó để điền sẵn cho file sau.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {skills.map((skill) => {
              const isSelected = selectedSkill?.id === skill.id;
              return (
                <div
                  key={skill.id}
                  onClick={() => setSelectedId(skill.id)}
                  className={`cursor-pointer p-4 transition ${
                    isSelected ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {skill.skill_code}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            skill.status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {SKILL_STATUS_LABEL[skill.status] || skill.status}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-700 mt-0.5">
                        {skill.partner_name} ({skill.partner_id})
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {skill.sheet_overrides.length} sheet · {skill.surcharge_templates.length}{' '}
                        phụ phí · {skill.qa_history.length} Q&A · Đã tự áp dụng{' '}
                        {skill.applied_count} lần
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right inspector */}
      <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {!selectedSkill ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Chọn một ghi nhớ bên trái để xem chi tiết hoặc xuất file `.md` / `.json`.
          </div>
        ) : (
          <div className="flex flex-col h-full">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {selectedSkill.skill_code} — {selectedSkill.partner_name}
                </h3>
                <p className="text-xs text-slate-500">
                  Phiên bản v{selectedSkill.version} · Tạo lúc{' '}
                  {formatDateTime(selectedSkill.created_at)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={`/api/v1/skills/${selectedSkill.id}/export?format=md`}
                  download={`${selectedSkill.skill_code}.md`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải .md
                </a>
                <a
                  href={`/api/v1/skills/${selectedSkill.id}/export?format=json`}
                  download={`${selectedSkill.skill_code}.json`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải .json
                </a>
                <Button variant="secondary"
                  type="button"
                  onClick={() => handleToggleStatus(selectedSkill)}
                >
                  {selectedSkill.status === 'ACTIVE' ? (
                    <>
                      <Archive className="h-3.5 w-3.5" />
                      Lưu trữ
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Kích hoạt
                    </>
                  )}
                </Button>
                <Button variant="softDanger"
                  type="button"
                  aria-label="Xóa ghi nhớ này"
                  title="Xóa ghi nhớ này"
                  onClick={() => handleDelete(selectedSkill)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200 bg-white">
              <SegmentedControl.Root size="1" value={viewMode} onValueChange={(next) => setViewMode(next as 'summary' | 'md' | 'json')}>
                <SegmentedControl.Item value="summary">Tóm tắt trực quan</SegmentedControl.Item>
                <SegmentedControl.Item value="md">Markdown (.md)</SegmentedControl.Item>
                <SegmentedControl.Item value="json">JSON (.json)</SegmentedControl.Item>
              </SegmentedControl.Root>
              {viewMode !== 'summary' && (
                <Button variant="secondary" size="1"
                  type="button"
                  onClick={handleCopyContent}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </Button>
              )}
            </div>

            {viewMode === 'summary' ? (
              <div className="p-4 space-y-4 overflow-auto max-h-[540px] text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">PPXD mặc định</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {defaultText(
                        selectedSkill.defaults.fuelStatus,
                        formatFuelStatus(selectedSkill.defaults.fuelStatus),
                        selectedSkill.defaults.fuelRatePercent,
                        selectedSkill.sheet_overrides.map((o) => o.fuelStatus),
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">VAT mặc định</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {defaultText(
                        selectedSkill.defaults.vatStatus,
                        formatVatStatus(selectedSkill.defaults.vatStatus),
                        selectedSkill.defaults.vatRatePercent,
                        selectedSkill.sheet_overrides.map((o) => o.vatStatus),
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">Tiền tệ / DIM</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {selectedSkill.defaults.currency} · /{selectedSkill.defaults.dimDivisor}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">Số lần tự áp dụng</div>
                    <div className="font-bold text-indigo-700 mt-0.5 tabular-nums">
                      {selectedSkill.applied_count} lần
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800">
                    Quy tắc từng Sheet ({selectedSkill.sheet_overrides.length} sheet)
                  </div>
                  {selectedSkill.sheet_overrides.some((o) => o.keptFrom) && (
                    <p className="text-[11px] text-slate-600">
                      Sheet ghi &ldquo;Giữ từ bản …&rdquo; không có trong bảng vừa duyệt, nên giữ câu trả lời của ghi nhớ trước.
                    </p>
                  )}
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <Table.Root size="1" variant="surface" className="text-[11px]">
                      <Table.Header className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                        <Table.Row>
                          <Table.ColumnHeaderCell>Sheet</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>Hãng</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>PPXD</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>VAT</Table.ColumnHeaderCell>
                        </Table.Row>
                      </Table.Header>
                      <Table.Body className="divide-y divide-slate-100">
                        {selectedSkill.sheet_overrides.map((ov) => (
                          <Table.Row key={ov.sheetName}>
                            <Table.Cell className="font-semibold text-slate-800">
                              {ov.sheetName}
                              {ov.keptFrom && <span className="block text-[10px] font-normal text-slate-500">{keptFromText(ov.keptFrom)}</span>}
                            </Table.Cell>
                            <Table.Cell className="text-slate-600">{ov.carrierCode || '—'}</Table.Cell>
                            <Table.Cell className="tabular-nums">
                              {rememberedText(ov.fuelStatus, formatFuelStatus(ov.fuelStatus), ov.fuelRatePercent)}
                            </Table.Cell>
                            <Table.Cell className="tabular-nums">
                              {rememberedText(ov.vatStatus, formatVatStatus(ov.vatStatus), ov.vatRatePercent)}
                            </Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                    </Table.Root>
                  </div>
                </div>

                {selectedSkill.qa_history.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-slate-800">
                      Quy tắc đã hỏi-đáp &amp; nhớ ({selectedSkill.qa_history.length} mục)
                    </div>
                    <div className="space-y-1.5">
                      {selectedSkill.qa_history.map((qa, idx) => (
                        <div key={`${qa.questionKey}-${idx}`} className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                          <div className="font-medium text-slate-700">{qa.questionVi}</div>
                          <div className="text-emerald-700 font-semibold mt-0.5">
                            ✓ Đã chốt: {qa.answerRaw || 'N/A'}
                          </div>
                          {qa.keptFrom && <div className="mt-0.5 text-[10px] text-slate-500">{keptFromText(qa.keptFrom)}</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <pre className="p-4 text-xs font-mono text-slate-800 bg-slate-950/5 overflow-auto max-h-[540px] whitespace-pre-wrap">
                {viewMode === 'md'
                  ? selectedSkill.skill_markdown
                  : JSON.stringify(
                      {
                        skill_code: selectedSkill.skill_code,
                        version: selectedSkill.version,
                        partner_id: selectedSkill.partner_id,
                        partner_name: selectedSkill.partner_name,
                        sheet_signature: selectedSkill.sheet_signature,
                        defaults: selectedSkill.defaults,
                        sheet_overrides: selectedSkill.sheet_overrides,
                        surcharge_templates: selectedSkill.surcharge_templates,
                        qa_history: selectedSkill.qa_history,
                      },
                      null,
                      2,
                    )}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
