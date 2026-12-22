'use client';

import { isOnDemandRule, isRequiredRule } from '@/lib/rule-review';
import { Button } from '@/components/ui';
import { useState } from 'react';
import { CheckCircle2, MessageSquare, RefreshCw } from 'lucide-react';
import { useBatchClarifications } from '@/hooks/usePricingQueries';
import { BulkRulePanel } from '@/components/features/BulkRulePanel';
import { PolicyRuleActions, type RuleEdits } from '@/components/features/PolicyRuleActions';
import type { BatchSummaryResponse, ToastNotice } from '@/types/pricing';
import { buildInterview } from '@/lib/interview';
import { useConfirm } from '@/components/blocks/ConfirmDialog';

type PolicyRule = BatchSummaryResponse['mandatory_surcharges'][number];

interface Task {
  key: string;
  group: string;
  title: string;
  rule: PolicyRule;
}

const RULE_LABEL: Record<string, string> = {
  CONDITION_NOTE: 'Điều khoản',
  COMMODITY: 'Phụ thu mặt hàng',
  MANDATORY_FEE: 'Phụ phí bắt buộc',
  UNSUPPORTED_RULE: 'Quy tắc chưa tự tính',
  EXEMPTION: 'Miễn trừ',
  LIMIT: 'Giới hạn',
  IMPORT_SURCHARGE: 'Phụ phí nhập khẩu',
  REMOTE_ZIPCODE: 'Vùng xa',
};

function groupTasks(tasks: Task[]): Array<[string, Task[]]> {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) groups.set(task.group, [...(groups.get(task.group) || []), task]);
  return Array.from(groups.entries());
}

const toTask = (r: PolicyRule): Task => ({
  key: r.id,
  group: RULE_LABEL[r.rule_category || ''] || 'Phụ phí',
  title: r.commodity_name_vi || r.commodity_code || 'Quy tắc',
  rule: r,
});

interface IntakeTaskBoardProps {
  batchId: string;
  rules: PolicyRule[];
  rulePending: boolean;
  onReviewRule: (ruleId: string, status: 'APPROVED' | 'HOLD', edits?: RuleEdits) => Promise<boolean>;
  onContinue: () => void;
  /** Không truyền khi màn trên đã có nút đọc lại */
  onReparse?: () => void;
  isReparsing: boolean;
  /** Câu hỏi chỉ trả lời ở Trợ lý bảng giá: một nơi, một con số */
  onOpenAssistant: () => void;
  onNotify: (notice: ToastNotice) => void;
}

/**
 * Bước 1 của màn chi tiết: duyệt phụ phí đọc từ file (cần bảng, số tiền, ghi chú gốc).
 * Câu hỏi về file (VAT, PPXD, ô chưa đọc, quy tắc tính giá...) trả lời ở Trợ lý bảng giá.
 */
export function IntakeTaskBoard({
  batchId,
  rules,
  rulePending,
  onReviewRule,
  onContinue,
  onReparse,
  isReparsing,
  onOpenAssistant,
  onNotify,
}: IntakeTaskBoardProps) {
  const confirm = useConfirm();
  const { data } = useBatchClarifications(batchId);
  const [selectedKey, setSelectedKey] = useState('');
  const [bulkMode, setBulkMode] = useState<'' | 'required' | 'onDemand'>('');

  const openQuestions = (data?.questions ?? []).filter((q) => q.status === 'OPEN' && q.severity === 'BLOCKER');
  // Khoản đã có câu hỏi bắt buộc thì trả lời ở Trợ lý, không liệt kê lại ở đây
  const askedRuleIds = new Set(openQuestions.map((q) => q.related_rule_id).filter(Boolean));
  const required = rules.filter(isRequiredRule).filter((r) => !askedRuleIds.has(r.id)).map(toTask);
  const onDemand = rules.filter(isOnDemandRule);
  const current = required.find((t) => t.key === selectedKey) ?? required[0];

  const ruleGroups = groupTasks(required).map(([group, tasks]): [string, PolicyRule[]] => [group, tasks.map((t) => t.rule)]);
  const onDemandGroups = groupTasks(onDemand.map(toTask)).map(([group, tasks]): [string, PolicyRule[]] => [group, tasks.map((t) => t.rule)]);
  const showBulk = bulkMode === 'required' && required.length > 0;
  const showOnDemand = bulkMode === 'onDemand' && onDemand.length > 0;
  // Cùng con số với Trợ lý bảng giá (gồm cả câu quy tắc theo sheet)
  const questionCount = buildInterview(data?.questions ?? []).openCount;
  const blocked = required.length > 0 || questionCount > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-bold text-slate-900">
          {required.length > 0 ? `Còn ${required.length} phụ phí cần duyệt` : 'Đã duyệt xong phụ phí bắt buộc'}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {blocked && (
            <span id="continue-blocked-reason" className="text-xs text-slate-600">
              Còn {[required.length > 0 && `${required.length} phụ phí`, questionCount > 0 && `${questionCount} câu hỏi`]
                .filter(Boolean)
                .join(' và ')}{' '}
              mới sang bước 2
            </span>
          )}
          {onReparse && (
            <Button
              variant="secondary"
              type="button"
              disabled={isReparsing}
              onClick={async () => {
                if (await confirm('Đọc lại file sẽ xóa các câu đã trả lời và phụ phí đã duyệt của bản này. Tiếp tục?', { confirmLabel: 'Đọc lại', danger: true })) onReparse();
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isReparsing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
              {isReparsing ? 'Đang đọc lại…' : 'Đọc lại file'}
            </Button>
          )}
          <Button
            variant="primary"
            type="button"
            disabled={blocked}
            aria-describedby={blocked ? 'continue-blocked-reason' : undefined}
            onClick={onContinue}
          >
            Tiếp: xem lại giá →
          </Button>
        </div>
      </div>

      {questionCount > 0 && required.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-950">
          <span>
            Còn <b className="tabular-nums">{questionCount}</b> câu hỏi về file (VAT, PPXD, ô chưa đọc, quy tắc tính giá...). Trả lời ở Trợ lý bảng giá, theo từng sheet.
          </span>
          <Button variant="primary" size="1" type="button" onClick={onOpenAssistant}>
            <MessageSquare aria-hidden className="size-3.5" /> Mở Trợ lý
          </Button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 md:grid-cols-[17rem_1fr]">
        <div className="min-h-0 overflow-y-auto rounded-xl border border-slate-200 bg-white pb-1">
          {required.length > 1 && (
            <Button
              variant="secondary"
              type="button"
              aria-pressed={showBulk}
              onClick={() => setBulkMode((v) => (v === 'required' ? '' : 'required'))}
              className="m-2 w-[calc(100%-1rem)]"
            >
              {showBulk ? '← Xem từng khoản' : `Duyệt / giữ nhiều khoản (${required.length})`}
            </Button>
          )}
          {groupTasks(required).map(([group, items]) => (
            <div key={group}>
              <div className="px-3 pt-2 pb-1 text-[11px] font-bold text-slate-500">
                {group} ({items.length})
              </div>
              {items.map((task) => (
                <Button
                  variant="plain"
                  key={task.key}
                  type="button"
                  aria-current={current?.key === task.key}
                  onClick={() => {
                    setBulkMode('');
                    setSelectedKey(task.key);
                  }}
                  className={`block w-full truncate px-3 py-1.5 text-left text-xs ${
                    current?.key === task.key ? 'bg-blue-600 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                  title={`${group}: ${task.title}`}
                >
                  {task.title}
                </Button>
              ))}
            </div>
          ))}
          {required.length === 0 && <p className="px-3 py-3 text-xs text-slate-500">Phụ phí bắt buộc: đã xong.</p>}
          {onDemand.length > 0 && (
            <Button
              variant="plain"
              type="button"
              aria-pressed={showOnDemand}
              onClick={() => setBulkMode((v) => (v === 'onDemand' ? '' : 'onDemand'))}
              className={`block w-full border-t border-slate-200 px-3 py-2 text-left text-xs font-bold ${
                showOnDemand ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Phụ phí duyệt khi cần ({onDemand.length})
            </Button>
          )}
        </div>

        <div className="min-h-0 min-w-0 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-800">
          {showBulk ? (
            <BulkRulePanel key="required" batchId={batchId} groups={ruleGroups} onNotify={onNotify} />
          ) : showOnDemand ? (
            <div className="space-y-2">
              <p className="rounded-lg bg-blue-50 px-3 py-2 text-blue-950">
                Không bắt buộc: bảng vẫn chốt được. Khoản chưa duyệt thì chọn loại hàng đó sẽ chưa báo được giá. Có thể
                duyệt sau, cả khi bảng đã đưa vào dùng.
              </p>
              <BulkRulePanel key="onDemand" batchId={batchId} groups={onDemandGroups} onNotify={onNotify} />
            </div>
          ) : !current ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-slate-600">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              <p className="text-sm font-semibold text-slate-900">
                {questionCount > 0 ? `Còn ${questionCount} câu hỏi về file (VAT, PPXD, quy tắc tính giá...)` : 'Bước 1 đã xong'}
              </p>
              {questionCount > 0 ? (
                <Button variant="primary" type="button" onClick={onOpenAssistant}>
                  Trả lời {questionCount} câu hỏi ở Trợ lý →
                </Button>
              ) : (
                <Button variant="primary" type="button" onClick={onContinue}>
                  Xem lại giá →
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-[11px] font-bold text-slate-500">
                {current.group} · sheet {current.rule.source_sheet_name || 'không rõ'}
                {current.rule.source_row_index ? `, dòng ${current.rule.source_row_index}` : ''}
              </div>
              <div className="text-sm font-semibold text-slate-900">{current.title}</div>
              {current.rule.notes && (
                <blockquote className="whitespace-pre-wrap border-l-4 border-slate-300 bg-slate-50 px-3 py-2">
                  {current.rule.notes}
                </blockquote>
              )}
              <div>
                Số máy đọc được:{' '}
                <strong className="tabular-nums">
                  {current.rule.surcharge_amount > 0
                    ? `${current.rule.surcharge_amount.toLocaleString('vi-VN')} ${current.rule.currency || 'VND'} (${current.rule.surcharge_unit})`
                    : 'không có số tiền'}
                </strong>
              </div>
              <p className="text-[11px] text-slate-500">
                Duyệt: dùng khi báo giá. Giữ lại: chưa dùng; nếu là khoản bắt buộc thì tuyến liên quan chưa báo giá được.
              </p>
              <PolicyRuleActions
                key={current.rule.id}
                rule={current.rule}
                pending={rulePending}
                onReview={(status, edits) => onReviewRule(current.rule.id, status, edits)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
