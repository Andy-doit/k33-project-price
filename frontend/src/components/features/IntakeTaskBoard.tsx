'use client';

import { isOnDemandRule, isRequiredRule } from '@/lib/rule-review';
import { Button, Checkbox, Input, Select } from '@/components/ui';
import { parseMoney } from '@/lib/money';
import { useRef, useState } from 'react';
import { bulkKeepGroup } from '@/lib/bulk-keep';
import { CheckCircle2, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { useAnswerClarificationMutation, useBatchClarifications } from '@/hooks/usePricingQueries';
import { ANSWER_IN_STEP1 } from '@/components/features/FindingsPanel';
import { SourceGrid } from '@/components/blocks/SourceGrid';
import { RemoteBatchPanel } from '@/components/features/RemoteBatchPanel';
import { BulkRulePanel } from '@/components/features/BulkRulePanel';
import { TaxBatchPanel, type TaxCategory } from '@/components/features/TaxBatchPanel';
import { PolicyRuleActions, type RuleEdits } from '@/components/features/PolicyRuleActions';
import type { BatchSummaryResponse, ClarificationQuestionItem, ToastNotice } from '@/types/pricing';

type PolicyRule = BatchSummaryResponse['mandatory_surcharges'][number];

type Task =
  | { key: string; kind: 'question'; group: string; title: string; question: ClarificationQuestionItem }
  | { key: string; kind: 'rule'; group: string; title: string; rule: PolicyRule }
  | { key: string; kind: 'remote'; group: string; title: string; questions: ClarificationQuestionItem[] }
  | { key: string; kind: 'tax'; group: string; title: string; category: TaxCategory; questions: ClarificationQuestionItem[] };

const CATEGORY_LABEL: Record<string, string> = {
  FUEL: 'Phụ phí nhiên liệu',
  VAT: 'Thuế VAT',
  EFFECTIVE_DATE: 'Ngày hiệu lực',
  FX: 'Tỷ giá',
  UNSUPPORTED_RULE: 'Quy tắc chưa tự tính',
  AI_NOTE: 'Cảnh báo cần xem',
};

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

/** Phân loại theo khóa câu hỏi để người duyệt biết ngay đây là loại việc gì. */
function describeQuestion(q: ClarificationQuestionItem): { group: string; title: string } {
  const sheet = q.target_sheet || '';
  const count = q.question_vi.match(/(?:còn|có)\s+(\d+)\s/)?.[1];
  const key = q.question_key || '';
  if (key.startsWith('UNREAD_CELLS:')) return { group: 'Ô số chưa đọc vào bảng giá', title: `${sheet} · ${count ?? '?'} ô` };
  if (key.startsWith('UNREAD_TEXT:')) return { group: 'Câu có số tiền chưa thành phụ phí', title: `${sheet} · ${count ?? '?'} câu` };
  if (key.startsWith('READBACK_MISMATCH:')) return { group: 'Giá lưu khác file gốc', title: `${sheet} · ${count ?? '?'} ô` };
  if (key.startsWith('VAL:')) return { group: 'Giá cần kiểm lại', title: [sheet, q.target_cell_or_ref].filter(Boolean).join(' · ') || q.question_vi };
  if (key.startsWith('REMOTE_ZIP_GROUP:')) {
    return { group: 'Phí vùng xa theo mã ZIP', title: [sheet, key.split(':').slice(2).join(':')].filter(Boolean).join(' · ') };
  }
  return { group: CATEGORY_LABEL[q.category] || 'Câu hỏi khác', title: sheet || q.question_vi };
}

const questionTask = (q: ClarificationQuestionItem): Task => ({
  key: `q:${q.id}`,
  kind: 'question',
  ...describeQuestion(q),
  question: q,
});

/** Các địa chỉ ô nêu trong câu hỏi ("O5=169000, …") để mở lưới file gốc. */
function cellsOf(q: ClarificationQuestionItem): string[] {
  const found: string[] = [];
  const pattern = /(?:^|[\s,])([A-Z]{1,3}\d{1,6})=/g;
  let hit: RegExpExecArray | null;
  while ((hit = pattern.exec(q.context_vi || '')) !== null) found.push(hit[1]);
  if (q.target_cell_or_ref && /^[A-Z]{1,3}\d{1,6}$/.test(q.target_cell_or_ref)) found.unshift(q.target_cell_or_ref);
  return found.filter((a, i) => found.indexOf(a) === i).slice(0, 12);
}

/** Loại câu hỏi chỉ cần đối chiếu rồi xác nhận: không có ô gõ tay, không lưu thành kinh nghiệm. */
const isAckOnly = (q: ClarificationQuestionItem) => /^(UNREAD_CELLS|UNREAD_TEXT|READBACK_MISMATCH):/.test(q.question_key || '');

/** Cảnh báo giá chỉ cần xác nhận đã nằm ở tab "Cần kiểm tra"; bước này không liệt kê lại. */
function onlyAcknowledge(q: ClarificationQuestionItem): boolean {
  const code = q.question_key?.match(/^VAL:([A-Z_]+):/)?.[1];
  return Boolean(code) && q.severity !== 'BLOCKER' && !ANSWER_IN_STEP1.has(code!);
}

function groupTasks(tasks: Task[]): Array<[string, Task[]]> {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) groups.set(task.group, [...(groups.get(task.group) || []), task]);
  return Array.from(groups.entries());
}

interface IntakeTaskBoardProps {
  batchId: string;
  rules: PolicyRule[];
  rulePending: boolean;
  onReviewRule: (ruleId: string, status: 'APPROVED' | 'HOLD', edits?: RuleEdits) => Promise<boolean>;
  onContinue: () => void;
  onReparse: () => void;
  isReparsing: boolean;
  onNotify: (notice: ToastNotice) => void;
}

export function IntakeTaskBoard({
  batchId,
  rules,
  rulePending,
  onReviewRule,
  onContinue,
  onReparse,
  isReparsing,
  onNotify,
}: IntakeTaskBoardProps) {
  const { data, isLoading, isError, refetch } = useBatchClarifications(batchId);
  const answer = useAnswerClarificationMutation();
  const [selectedKey, setSelectedKey] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [freeText, setFreeText] = useState('');
  /** Số đại lý báo, gõ tay: mức % (PPXD, VAT) hoặc mức phí */
  const [typed, setTyped] = useState({ value: '', unit: '', currency: '' });
  const [applyAll, setApplyAll] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [bulkMode, setBulkMode] = useState<'' | 'required' | 'onDemand'>('');
  const [dateDraft, setDateDraft] = useState('');
  const [fxDraft, setFxDraft] = useState<Record<string, string>>({});
  const [gridCell, setGridCell] = useState('');
  const [typedPreview, setTypedPreview] = useState<{ token: string; summary: string; scope: string | null; text: string } | null>(null);
  const [confirmKeep, setConfirmKeep] = useState(false);
  /** Khác null khi đang ghi cả nhóm: giữ màn hình đứng yên ở tiến trình cho tới khi xong */
  const [keeping, setKeeping] = useState<{ done: number; total: number } | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  if (isLoading) return <p className="p-6 text-center text-xs text-slate-500">Đang lập danh sách việc cần làm…</p>;
  if (isError || !data) {
    return (
      <p className="p-6 text-center text-xs text-rose-700">
        Không tải được danh sách việc.{' '}
        <Button variant="link" type="button" onClick={() => void refetch()}>
          Thử lại
        </Button>
      </p>
    );
  }

  const open = data.questions.filter((q) => q.status === 'OPEN');
  const blockers = open.filter((q) => q.severity === 'BLOCKER');
  // Khoản đã có câu hỏi bắt buộc thì chỉ hiện một lần, dưới dạng câu hỏi
  const askedRuleIds = new Set(blockers.map((q) => q.related_rule_id).filter(Boolean));
  const toCheck = rules.filter(isRequiredRule);
  const onDemand = rules.filter(isOnDemandRule);
  const ruleIdsToCheck = new Set(toCheck.map((r) => r.id));

  // Từ hai sheet thiếu cùng một mục trở lên thì hỏi chung một lần
  const taxTasks = (['FUEL', 'VAT'] as const).flatMap((category): Task[] => {
    const questions = blockers.filter((q) => q.category === category && q.question_key?.startsWith(`SHEET_${category}:`));
    if (questions.length < 2) return [];
    return [{ key: `tax:${category}`, kind: 'tax', group: CATEGORY_LABEL[category], title: `${questions.length} sheet chưa có mức`, category, questions }];
  });
  // Chỉ gộp nhóm đã đọc đủ số tiền; nhóm còn phải gõ số vẫn hỏi riêng
  const readable = blockers.filter((q) => q.category === 'REMOTE_ZIP' && q.suggested_options.some((o) => o.value === 'APPROVE_AS_READ'));
  const remoteTasks: Task[] = readable.length < 2
    ? []
    : [{ key: 'remote', kind: 'remote', group: 'Phí vùng xa theo mã ZIP', title: `${readable.length} nhóm cần đối chiếu`, questions: readable }];
  const merged = new Set([...taxTasks, ...remoteTasks].flatMap((t) => (t.kind === 'tax' || t.kind === 'remote' ? t.questions.map((q) => q.id) : [])));

  const required: Task[] = [
    ...taxTasks,
    ...remoteTasks,
    ...blockers.filter((q) => !merged.has(q.id)).map(questionTask),
    ...toCheck
      .filter((r) => !askedRuleIds.has(r.id))
      .map((r): Task => ({
        key: `r:${r.id}`,
        kind: 'rule',
        group: RULE_LABEL[r.rule_category || ''] || 'Phụ phí',
        title: r.commodity_name_vi || r.commodity_code || 'Quy tắc',
        rule: r,
      })),
  ];
  const optional: Task[] = open
    .filter((q) => q.severity !== 'BLOCKER' && !onlyAcknowledge(q) && !(q.related_rule_id && ruleIdsToCheck.has(q.related_rule_id)))
    .map(questionTask);
  const done: Task[] = data.questions.filter((q) => q.status !== 'OPEN' && !onlyAcknowledge(q)).map(questionTask);

  const everything = [...required, ...optional, ...done];
  // Việc vừa làm xong rời danh sách thì tự chuyển sang việc kế
  const current = everything.find((t) => t.key === selectedKey && (t.kind !== 'question' || t.question.status === 'OPEN' || showDone))
    ?? required[0]
    ?? (showOptional ? optional[0] : undefined);

  const ruleGroups = groupTasks(required.filter((t) => t.kind === 'rule')).map(
    ([group, tasks]): [string, PolicyRule[]] => [group, tasks.flatMap((t) => (t.kind === 'rule' ? [t.rule] : []))],
  );
  const bulkCount = ruleGroups.reduce((sum, [, list]) => sum + list.length, 0);
  const onDemandGroups = Object.entries(
    onDemand.reduce<Record<string, PolicyRule[]>>((groups, rule) => {
      const label = RULE_LABEL[rule.rule_category || ''] || 'Phụ phí';
      groups[label] = [...(groups[label] || []), rule];
      return groups;
    }, {}),
  );
  const showBulk = bulkMode === 'required' && bulkCount > 0;
  const showOnDemand = bulkMode === 'onDemand' && onDemand.length > 0;

  const select = (key: string) => {
    setBulkMode('');
    setDateDraft('');
    setFxDraft({});
    setGridCell('');
    setTypedPreview(null);
    setSelectedKey(key);
    setFreeText('');
    setTyped({ value: '', unit: '', currency: '' });
    setApplyAll(false);
    setConfirmKeep(false);
    setError('');
    // Màn hẹp: danh sách dài đẩy phần trả lời xuống dưới, nên tự cuộn tới đó
    if (key && typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }
  };

  const question = current?.kind === 'question' ? current.question : null;
  const sameCategory = question
    ? open.filter((q) => q.category === question.category).length
    : 0;
  const canApplyAll = Boolean(question && (question.category === 'FUEL' || question.category === 'VAT') && sameCategory > 1);
  const keepGroup = bulkKeepGroup(question, open.filter((q) => q.severity === question?.severity));

  // Ghi từng câu một để lỗi giữa chừng thì biết đã xong đến đâu
  const keepAll = async () => {
    if (!keepGroup) return;
    setError('');
    setKeeping({ done: 0, total: keepGroup.questions.length });
    let done = 0;
    try {
      for (const item of keepGroup.questions) {
        await answer.mutateAsync({
          batchId,
          questionId: item.id,
          selected_option_value: keepGroup.optionValue,
          save_to_skill: false,
          skipRefresh: done < keepGroup.questions.length - 1,
        });
        done += 1;
        setKeeping({ done, total: keepGroup.questions.length });
      }
      onNotify({ type: 'success', message: `Đã ghi ${done} mục: ${keepGroup.optionLabel}` });
      select('');
    } catch (err) {
      void refetch();
      setError(`Mới ghi ${done}/${keepGroup.questions.length} mục. ${err instanceof Error ? err.message : 'Không ghi được.'}`);
    } finally {
      setKeeping(null);
      setConfirmKeep(false);
    }
  };

  const submit = async (payload: {
    selected_option_value?: string;
    free_text_answer?: string;
    payload?: Record<string, unknown>;
    preview_token?: string;
  }) => {
    if (!question) return;
    setError('');
    try {
      await answer.mutateAsync({
        batchId,
        questionId: question.id,
        save_to_skill: remember && !(question && isAckOnly(question)),
        apply_to_all_same_category: canApplyAll && applyAll,
        ...payload,
      });
      onNotify({ type: 'success', message: `Đã ghi câu trả lời cho ${question.target_sheet || 'câu hỏi'}.` });
      select('');
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (payload.payload?.rates && !payload.payload.confirm_unusual && message.includes('bất thường')
        && window.confirm(`${message}\n\nVẫn lưu số này?`)) {
        await submit({ ...payload, payload: { ...payload.payload, confirm_unusual: true } });
        return;
      }
      setError(message || 'Không ghi được câu trả lời.');
    }
  };

  const renderList = (tasks: Task[]) =>
    groupTasks(tasks).map(([group, items]) => (
      <div key={group}>
        <div className="px-3 pt-2 pb-1 text-[11px] font-bold text-slate-500">
          {group} ({items.length})
        </div>
        {items.map((task) => (
          <Button variant="plain"
            key={task.key}
            type="button"
            aria-current={current?.key === task.key}
            onClick={() => select(task.key)}
            className={`block w-full truncate px-3 py-1.5 text-left text-xs ${
              current?.key === task.key ? 'bg-blue-600 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
            title={`${group}: ${task.title}`}
          >
            {task.title}
          </Button>
        ))}
      </div>
    ));

  const toggle = (label: string, count: number, openState: boolean, onToggle: () => void) => (
    <Button variant="plain"
      type="button"
      aria-expanded={openState}
      onClick={onToggle}
      className="flex w-full items-center gap-1 border-t border-slate-200 px-3 py-2 text-left text-xs font-bold text-slate-600 hover:bg-slate-50"
    >
      {openState ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      {label} ({count})
    </Button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-bold text-slate-900">
          {required.length > 0 ? `Còn ${required.length} việc bắt buộc` : 'Đã xong việc bắt buộc'}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary"
            type="button"
            disabled={isReparsing}
            onClick={() => {
              if (window.confirm('Đọc lại file sẽ xóa các câu đã trả lời và phụ phí đã duyệt của bản này. Tiếp tục?')) onReparse();
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isReparsing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            {isReparsing ? 'Đang đọc lại…' : 'Đọc lại file'}
          </Button>
          <Button variant="primary"
            type="button"
            disabled={required.length > 0}
            onClick={onContinue}
          >
            Tiếp: xem lại giá →
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 md:grid-cols-[17rem_1fr]">
        <div className="min-h-0 overflow-y-auto rounded-xl border border-slate-200 bg-white pb-1">
          {bulkCount > 1 && (
            <Button variant="secondary"
              type="button"
              aria-pressed={showBulk}
              onClick={() => setBulkMode((v) => (v === 'required' ? '' : 'required'))}
              className="m-2 w-[calc(100%-1rem)]"
            >
              {showBulk ? '← Xem từng việc' : `Duyệt / giữ nhiều khoản (${bulkCount})`}
            </Button>
          )}
          {renderList(required)}
          {required.length === 0 && <p className="px-3 py-3 text-xs text-emerald-700">Không còn việc bắt buộc.</p>}
          {onDemand.length > 0 && (
            <Button variant="plain"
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
          {toggle('Nên xem, không chặn duyệt', optional.length, showOptional, () => setShowOptional((v) => !v))}
          {showOptional && renderList(optional)}
          {toggle('Đã trả lời', done.length, showDone, () => setShowDone((v) => !v))}
          {showDone && renderList(done)}
        </div>

        <div ref={detailRef} className="min-h-0 min-w-0 scroll-mt-4 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-800">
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
          ) : keeping ? (
            <p role="status" className="py-10 text-center text-sm font-semibold text-slate-900 tabular-nums">
              Đang ghi {keeping.done}/{keeping.total} mục. Đừng đóng trang.
            </p>
          ) : !current ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-slate-600">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              <p className="text-sm font-semibold text-slate-900">Không còn việc bắt buộc.</p>
              <p>Xem lại giá và tab "Cần kiểm tra" rồi sang bước 3 để chốt duyệt.</p>
              <Button variant="primary" type="button" onClick={onContinue}>
                Xem lại giá →
              </Button>
            </div>
          ) : current.kind === 'remote' ? (
            <RemoteBatchPanel key={batchId} batchId={batchId} questions={current.questions} onNotify={onNotify} />
          ) : current.kind === 'tax' ? (
            <TaxBatchPanel key={`${batchId}:${current.category}`} batchId={batchId} category={current.category} questions={current.questions} onNotify={onNotify} />
          ) : current.kind === 'rule' ? (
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
          ) : (
            <div className="space-y-3">
              <div className="text-[11px] font-bold text-slate-500">
                {current.group}
                {current.question.target_sheet ? ` · sheet ${current.question.target_sheet}` : ''}
              </div>
              <div className="text-sm font-semibold text-slate-900">{current.question.question_vi.replace(/^\[Validator\]\s*/, '')}</div>
              {current.question.context_vi && (
                <p className="max-h-52 overflow-y-auto whitespace-pre-wrap text-slate-600">{current.question.context_vi}</p>
              )}
              {current.question.target_sheet && cellsOf(current.question).length > 0 && (
                <div className="space-y-1.5">
                  {cellsOf(current.question).length > 1 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] text-slate-500">Xem ô:</span>
                      {cellsOf(current.question).map((address) => (
                        <Button variant="plain"
                          key={address}
                          type="button"
                          aria-pressed={(gridCell || cellsOf(current.question)[0]) === address}
                          onClick={() => setGridCell(address)}
                          className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            (gridCell || cellsOf(current.question)[0]) === address
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {address}
                        </Button>
                      ))}
                    </div>
                  )}
                  <SourceGrid
                    key={`${current.question.id}:${gridCell || cellsOf(current.question)[0]}`}
                    batchId={batchId}
                    sheet={current.question.target_sheet}
                    cell={gridCell || cellsOf(current.question)[0]}
                  />
                </div>
              )}
              {current.question.status !== 'OPEN' && (
                <p className="rounded bg-emerald-50 px-3 py-2 text-emerald-800">
                  Đã trả lời: {current.question.answer_raw || 'đã xác nhận'}. Chọn lại bên dưới nếu muốn sửa.
                </p>
              )}
              {canApplyAll && (
                <label className="flex items-center gap-1.5 font-semibold">
                  <Checkbox checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} />
                  Áp cho cả {sameCategory} sheet còn thiếu mục này
                </label>
              )}
              <div className="flex flex-wrap gap-1.5">
                {current.question.suggested_options.map((option) => (
                  <Button variant="secondary"
                    key={option.value}
                    type="button"
                    disabled={answer.isPending}
                    onClick={() => void submit({ selected_option_value: option.value })}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
              {keepGroup && (
                <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
                  <div className="font-semibold">
                    Có {keepGroup.questions.length} mục cùng loại. Xem hết danh sách, mục nào sai thì trả lời riêng mục đó trước.
                  </div>
                  <ul className="max-h-56 divide-y divide-amber-200 overflow-y-auto rounded border border-amber-200 bg-white text-slate-700" tabIndex={0} aria-label="Các mục cùng loại">
                    {keepGroup.questions.map((item) => (
                      <li key={item.id} className="px-2 py-1.5">
                        <div className="font-semibold text-slate-900">{item.question_vi}</div>
                        {item.context_vi && <div className="whitespace-pre-line text-[11px]">{item.context_vi}</div>}
                      </li>
                    ))}
                  </ul>
                  <Button
                    variant={confirmKeep ? 'warn' : 'secondary'}
                    type="button"
                    disabled={answer.isPending}
                    onClick={() => (confirmKeep ? void keepAll() : setConfirmKeep(true))}
                  >
                    {confirmKeep
                      ? `Bấm lần nữa để ghi cả ${keepGroup.questions.length} mục`
                      : `${keepGroup.optionLabel} (cả ${keepGroup.questions.length} mục)`}
                  </Button>
                </div>
              )}
              {current.question.question_key === 'BATCH_FOREIGN_CURRENCY' && (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const rates = Object.fromEntries(
                      Object.entries(fxDraft)
                        .map(([cur, text]) => [cur, Number(text.replace(/[.,\s]/g, ''))] as const)
                        .filter(([, value]) => value > 0),
                    );
                    if (Object.keys(rates).length > 0) void submit({ payload: { rates } });
                    else setError('Nhập ít nhất một tỷ giá lớn hơn 0.');
                  }}
                >
                  {(current.question.target_cell_or_ref || '').split(',').map((raw) => raw.trim()).filter(Boolean).map((cur) => (
                    <label key={cur} className="flex flex-col gap-0.5 font-semibold">
                      1 {cur} = ? đ
                      <Input
                        inputMode="numeric"
                        value={fxDraft[cur] || ''}
                        onChange={(e) => setFxDraft((d) => ({ ...d, [cur]: e.target.value }))}
                        className="w-28"
                      />
                    </label>
                  ))}
                  <Button variant="dark"
                    type="submit"
                    disabled={answer.isPending}
                  >
                    Lưu tỷ giá
                  </Button>
                </form>
              )}
              {current.question.category === 'EFFECTIVE_DATE' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 font-semibold">
                    Hoặc chọn ngày:
                    <Input
                      type="date"
                      value={dateDraft}
                      onChange={(e) => setDateDraft(e.target.value)}
                    />
                  </label>
                  <Button variant="dark"
                    type="button"
                    disabled={!dateDraft || answer.isPending}
                    onClick={() => void submit({ payload: { effective_from: dateDraft } })}
                  >
                    Dùng ngày này
                  </Button>
                </div>
              )}
              {current.question.status === 'OPEN' && (current.question.category === 'FUEL' || current.question.category === 'VAT') && (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const rate = Number(typed.value.replace(',', '.'));
                    if (!typed.value.trim() || !(rate >= 0 && rate <= 100)) {
                      setError('Nhập mức % từ 0 đến 100, đúng số đại lý báo.');
                      return;
                    }
                    const key = current.question.category === 'FUEL' ? 'fuel' : 'vat';
                    void submit({ payload: { [`${key}_status`]: 'EXCL', [`${key}_rate_percent`]: rate } });
                  }}
                >
                  <span className="font-semibold">Chưa gồm, cộng thêm</span>
                  <Input
                    aria-label="Mức % đại lý báo"
                    inputMode="decimal"
                    className="w-20"
                    value={typed.value}
                    onChange={(e) => setTyped((t) => ({ ...t, value: e.target.value }))}
                    placeholder="%"
                  />
                  <Button variant="dark" type="submit" disabled={answer.isPending || !typed.value.trim()}>
                    Ghi mức %
                  </Button>
                </form>
              )}
              {current.question.status === 'OPEN' && (current.question.category === 'SURCHARGE_AMOUNT' || current.question.category === 'REMOTE_ZIP') && (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const amount = parseMoney(typed.value);
                    if (!(amount > 0) || !typed.unit || !typed.currency) {
                      setError('Nhập mức phí lớn hơn 0, chọn đơn vị và loại tiền theo đúng file hoặc lời đại lý.');
                      return;
                    }
                    void submit({
                      payload: { surcharge_amount: amount, surcharge_unit: typed.unit, currency: typed.currency, rule_status: 'APPROVED' },
                    });
                  }}
                >
                  <span className="font-semibold">Mức phí đại lý báo</span>
                  <Input
                    aria-label="Mức phí"
                    inputMode="decimal"
                    className="w-28"
                    value={typed.value}
                    onChange={(e) => setTyped((t) => ({ ...t, value: e.target.value }))}
                    placeholder="VD: 200.000"
                  />
                  <Select aria-label="Loại tiền" value={typed.currency} onChange={(e) => setTyped((t) => ({ ...t, currency: e.target.value }))}>
                    <option value="">Loại tiền</option>
                    {['VND', 'USD', 'AUD', 'EUR', 'CAD'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </Select>
                  <Select aria-label="Đơn vị tính" value={typed.unit} onChange={(e) => setTyped((t) => ({ ...t, unit: e.target.value }))}>
                    <option value="">Tính theo</option>
                    <option value="PER_SHIPMENT">mỗi lô</option>
                    <option value="PER_PACKAGE">mỗi kiện</option>
                    <option value="PER_KG">mỗi kg</option>
                  </Select>
                  <Button variant="dark" type="submit" disabled={answer.isPending || !typed.value.trim()}>
                    Ghi mức phí
                  </Button>
                </form>
              )}
              {!isAckOnly(current.question) && (
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = freeText.trim();
                  if (!text || !question) return;
                  setError('');
                  // Chưa ghi gì: cho xem hệ thống hiểu câu gõ tay thế nào rồi người dùng mới bấm ghi
                  answer
                    .mutateAsync({ batchId, questionId: question.id, free_text_answer: text, preview: true })
                    .then((view) => {
                      if (view.preview_token) {
                        setTypedPreview({ token: view.preview_token, summary: view.summary_vi || '', scope: view.scope_sheet ?? null, text });
                      }
                    })
                    .catch((err) => setError(err instanceof Error ? err.message : 'Không hiểu được câu trả lời.'));
                }}
              >
                <Input
                  value={freeText}
                  onChange={(e) => {
                    setFreeText(e.target.value);
                    setTypedPreview(null);
                  }}
                  maxLength={400}
                  aria-label="Câu trả lời của bạn"
                  placeholder="Hoặc gõ câu trả lời (VD: 18%, đã gồm VAT)"
                  className="min-w-[14rem] flex-1"
                />
                <Button variant="dark"
                  type="submit"
                  disabled={answer.isPending || !freeText.trim()}
                >
                  Xem trước
                </Button>
              </form>
              )}
              {typedPreview && (
                <div role="status" className="space-y-2 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2.5">
                  <p className="font-semibold text-blue-950">
                    Hệ thống hiểu: {typedPreview.summary}
                    {typedPreview.scope ? ` (áp cho sheet ${typedPreview.scope})` : ''}
                  </p>
                  <p className="text-[11px] text-blue-900">Chưa ghi gì. Đúng ý thì bấm Ghi; sai thì sửa lại câu của bạn.</p>
                  <div className="flex gap-2">
                    <Button variant="primary"
                      type="button"
                      disabled={answer.isPending}
                      onClick={() => void submit({ free_text_answer: typedPreview.text, preview_token: typedPreview.token })}
                    >
                      Ghi vào bảng giá
                    </Button>
                    <Button variant="secondary"
                      type="button"
                      onClick={() => setTypedPreview(null)}
                    >
                      Sửa lại
                    </Button>
                  </div>
                </div>
              )}
              {!isAckOnly(current.question) && (
                <label className="flex items-center gap-1.5 text-slate-600">
                  <Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  Ghi nhớ cho lần sau của nhà cung cấp này
                </label>
              )}
              {answer.isPending && <p role="status">Đang ghi…</p>}
              {error && (
                <p role="alert" className="font-semibold text-rose-700">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
