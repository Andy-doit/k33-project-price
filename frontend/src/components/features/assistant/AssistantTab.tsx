'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Paperclip } from 'lucide-react';
import { Button, Modal, ModalTitle } from '@/components/ui';
import {
  useAiConfig,
  useAssistantSummary,
  useBatchClarifications,
  useBatchSummary,
  useSheetRules,
  useBatches,
  useExpiringTables,
  useReparseBatchMutation,
  useUploadFileMutation,
} from '@/hooks/usePricingQueries';
import { aiQuoteHolds, answeredByText, answeredQuestions, approvalTodo, blockerInChat, blockerText, diffChips, isAuditQuestion, pendingFindings, readingText } from '@/lib/assistant';
import { formatPlainDate } from '@/lib/datetime';
import { formatBatchStatus } from '@/lib/labels';
import type { ToastNotice } from '@/types/pricing';
import { useFocusRescue } from '@/hooks/useFocusRescue';
import { QuestionCard } from './QuestionCard';
import { FindingsCard } from './FindingsCard';
import { Optional, SheetInterview } from './SheetInterview';
import { SupplierQuestionsCard } from './SupplierQuestionsCard';
import { BasicAllinCard } from './BasicAllinCard';
import { RemoteBatchPanel } from '@/components/features/RemoteBatchPanel';
import { buildInterview, supplierQuestions } from '@/lib/interview';
import { ApproveCard } from './ApproveCard';
import { DraftTablePanel, type TableFocus } from './DraftTablePanel';
import { AiWaitingCard } from './AiWaitingCard';
import { AiRereadButton } from './AiRereadButton';

interface Props {
  selectedBatchId: string;
  onSelectBatch: (batchId: string) => void;
  onOpenDetail: (batchId: string) => void;
  onOpenRates: () => void;
  onNotify: (notice: ToastNotice) => void;
}

/** Trợ lý bảng giá: nạp file, trả lời câu hỏi, xác nhận giá đổi và duyệt ngay trong hội thoại. */
export function AssistantTab({ selectedBatchId, onSelectBatch, onOpenDetail, onOpenRates, onNotify }: Props) {
  // Bảng vừa xem: về danh sách thì đặt focus lại đúng dòng đó, người dùng bàn phím không phải Tab lại từ đầu trang
  const [returnTo, setReturnTo] = useState('');
  if (!selectedBatchId) return <AssistantHome onSelectBatch={onSelectBatch} onNotify={onNotify} returnFocusTo={returnTo} />;
  return (
    <AssistantChat
      key={selectedBatchId}
      batchId={selectedBatchId}
      onBack={() => {
        setReturnTo(selectedBatchId);
        onSelectBatch('');
      }}
      onOpenDetail={() => onOpenDetail(selectedBatchId)}
      onOpenRates={onOpenRates}
      onNotify={onNotify}
    />
  );
}

/* ---------------- Màn đầu: nạp file, bảng đang chờ, bảng sắp hết hạn ---------------- */

const ACCEPT = '.xlsx,.csv,.pdf,.png,.jpg,.jpeg';
/** Bảng chưa có giá nào vì chưa đọc được file (ảnh/PDF cần AI, hoặc lần nạp bị đứt) */
const NOT_READ = ['AI_UNAVAILABLE', 'INGESTING'];

/**
 * Bảng đang chờ: nói rõ còn bao nhiêu câu. Số do máy chủ đếm trong danh sách bảng (cùng cách đếm với màn hội thoại),
 * không gọi danh sách câu hỏi của từng bảng (25 bảng = 25 lần đồng bộ câu hỏi mỗi lần mở màn).
 */
function waitingLabel(openCount: number | undefined): string {
  if (openCount === undefined) return 'Đang chờ duyệt';
  return openCount > 0 ? `Còn ${openCount} câu hỏi` : 'Đang chờ duyệt';
}

function AssistantHome({
  onSelectBatch,
  onNotify,
  returnFocusTo = '',
}: {
  onSelectBatch: (id: string) => void;
  onNotify: (n: ToastNotice) => void;
  returnFocusTo?: string;
}) {
  const upload = useUploadFileMutation();
  const { data: batches = [], isSuccess: batchesLoaded } = useBatches();
  const waitingHeading = useRef<HTMLHeadingElement>(null);
  const focusReturned = useRef(false);
  // FOCUS-4: nút mở bảng đã bị gỡ khi sang hội thoại; quay về thì focus dòng bảng đó, bảng không còn chờ thì focus tiêu đề danh sách
  useEffect(() => {
    if (!returnFocusTo || !batchesLoaded || focusReturned.current) return;
    focusReturned.current = true;
    const row = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-batch-id]')).find((b) => b.dataset.batchId === returnFocusTo);
    (row ?? waitingHeading.current)?.focus();
  }, [returnFocusTo, batchesLoaded]);
  const { data: expiring = [] } = useExpiringTables(7);
  const { data: aiConfig } = useAiConfig();
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [sent, setSent] = useState(0);

  const send = async (files: File[], partnerId = 'AUTO') => {
    setError('');
    const failed: string[] = [];
    for (const file of files) {
      try {
        // Máy chủ đọc ngầm; tiến độ, kết quả và câu hỏi đại lý hiện ở khung góc dưới phải
        await upload.mutateAsync({ file, partnerId });
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : 'không gửi được'}`);
      }
    }
    if (failed.length) setError(failed.join(' · '));
    setSent(files.length - failed.length);
  };

  const waiting = batches.filter((b) => ['PENDING_REVIEW', 'APPROVED', 'AI_UNAVAILABLE', 'INGESTING'].includes(b.batch_status));

  return (
    <div className="mx-auto w-full max-w-3xl xl:max-w-5xl 2xl:max-w-7xl space-y-5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void send(Array.from(e.dataTransfer.files));
        }}
        className={`rounded-2xl border-2 border-dashed px-6 py-8 text-center ${dragging ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-white'}`}
      >
        <p className="text-base font-bold text-slate-900">Thả file bảng giá của đại lý vào đây</p>
        <p className="mx-auto mt-1 max-w-[80ch] text-sm text-slate-600">Excel, CSV, PDF hoặc ảnh. Em đọc xong sẽ hỏi những chỗ chưa rõ, anh/chị trả lời rồi duyệt.</p>
        {aiConfig?.enabled === false && <p className="mt-1 text-xs font-semibold text-amber-800">AI đang tắt: ảnh và PDF chưa đọc được, Excel/CSV vẫn đọc bình thường.</p>}
        <input
          ref={inputRef}
          name="price-file"
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => {
            void send(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <Button variant="dark" size="3" type="button" className="mt-4" disabled={upload.isPending} onClick={() => inputRef.current?.click()}>
          {upload.isPending ? 'Đang gửi…' : 'Chọn file'}
        </Button>
        {sent > 0 && (
          <p className="mt-3 text-sm text-slate-600" aria-live="polite">
            Đã gửi {sent} file. Em đọc ngầm, tiến độ ở góc dưới phải; anh/chị cứ làm việc khác.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm font-semibold text-rose-700">
            {error}
          </p>
        )}
      </div>

      {expiring.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-900">Bảng giá sắp hết hạn</h2>
          <ul className="mt-1.5 space-y-1 text-sm text-slate-800">
            {expiring.map((t) => (
              <li key={t.batch_id}>
                <b>{t.partner_name ?? t.batch_code}</b> · {t.source_filename ?? t.batch_code} ·{' '}
                {t.expired ? (
                  <span className="font-semibold text-rose-700">đã hết hạn {formatPlainDate(t.effective_to)}, không dùng để báo giá</span>
                ) : (
                  <span>
                    hết hạn {formatPlainDate(t.effective_to)} (còn {t.days_left} ngày)
                    {t.successor && (
                      <span className="text-emerald-800">
                        {' '}· đã có bảng thay từ {formatPlainDate(t.successor.effective_from)} (
                        {t.successor.source_filename ?? t.successor.batch_code})
                      </span>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-slate-600">
            {expiring.every((t) => !t.expired && t.successor)
              ? 'Bảng hẹn ngày tự thay khi tới ngày. Chỉ cần xin file mới nếu bảng đó thiếu dịch vụ.'
              : 'Xin đại lý file mới rồi thả vào ô ở trên.'}
          </p>
        </section>
      )}

      <AiWaitingCard batches={batches} aiConfig={aiConfig} onNotify={onNotify} />

      <section>
        <h2 ref={waitingHeading} tabIndex={-1} className="mb-2 text-sm font-bold text-slate-900 outline-none">
          Bảng giá đang chờ duyệt
        </h2>
        {waiting.length === 0 ? (
          <p className="text-sm text-slate-500">Không có bảng nào đang chờ.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {waiting.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  data-batch-id={b.id}
                  onClick={() => onSelectBatch(b.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-slate-900">{b.partner_name}</span>
                    <span className="block truncate text-xs text-slate-500" title={b.source_filename ?? b.batch_code}>
                      {b.source_filename ?? b.batch_code} · {b.total_rows_extracted.toLocaleString('vi-VN')} giá
                    </span>
                  </span>
                  <span
                    className={`shrink-0 text-xs font-semibold ${
                      b.batch_status === 'APPROVED'
                        ? 'text-emerald-700'
                        : b.saving
                        ? 'text-slate-600'
                        : NOT_READ.includes(b.batch_status)
                        ? 'text-rose-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {b.batch_status === 'APPROVED' ? (
                      'Đã duyệt, chờ áp dụng'
                    ) : b.saving ? (
                      'Đang lưu…'
                    ) : NOT_READ.includes(b.batch_status) ? (
                      'Chưa đọc được'
                    ) : (
                      waitingLabel(b.open_question_count)
                    )}{' '}
                    →
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ---------------- Hội thoại cho một bảng giá ---------------- */

/** Việc phải làm ở màn chi tiết (sửa hàng loạt, xem ô gốc, khai vùng) */
function Bubble({ from, children }: { from: 'me' | 'bot'; children: React.ReactNode }) {
  return from === 'me' ? (
    <div className="ml-auto max-w-[80%] rounded-xl bg-blue-600 px-3.5 py-2.5 text-sm text-white">{children}</div>
  ) : (
    <div className={`${CARD} text-slate-800`}>{children}</div>
  );
}

const TONE: Record<'ok' | 'warn' | 'info', string> = {
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warn: 'bg-amber-50 text-amber-900 border-amber-300',
  info: 'bg-slate-50 text-slate-700 border-slate-200',
};

/** Một kiểu thẻ cho mọi khối trong hội thoại: cùng viền, bo góc, đệm 16 px */
const CARD = 'rounded-xl border border-slate-200 bg-white p-4 text-sm';

const STATUS_DOT: Record<'ok' | 'warn' | 'info', string> = { ok: 'bg-emerald-500', warn: 'bg-amber-500', info: 'bg-slate-400' };
const STATUS_TEXT: Record<'ok' | 'warn' | 'info', string> = { ok: 'text-emerald-800', warn: 'text-amber-800', info: 'text-slate-700' };

/** Việc còn lại, đếm theo thứ người dùng làm (câu hỏi, chỗ cần xác nhận, phụ phí): mọi màn cùng con số */
function workLeft(questions: number, findings: number, blockers: Array<{ code: string; count: number }>): string {
  const fees = blockers.find((b) => b.code === 'SURCHARGE_RULES')?.count ?? 0;
  return [
    questions > 0 ? `${questions} câu hỏi` : '',
    findings > 0 ? `${findings} chỗ cần xác nhận` : '',
    fees > 0 ? `${fees} phụ phí cần duyệt` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Dòng trạng thái đầu thẻ tóm tắt; locked = sheet đang khóa báo giá (chờ đại lý hoặc chưa chốt quy tắc) */
export function summaryState(s: {
  batch_status: string;
  ready_to_approve: boolean;
  blockers: unknown[];
  effective_from?: string | null;
  effective_to?: string | null;
  sheet_count?: number;
}, work = '', locked: string[] = []): { tone: 'ok' | 'warn' | 'info'; text: string } {
  if (s.batch_status === 'ACTIVE') {
    const label = formatBatchStatus('ACTIVE', { effective_from: s.effective_from, effective_to: s.effective_to });
    if (!label.startsWith('Đang áp dụng')) return { tone: 'warn', text: label };
    if (locked.length > 0 && s.sheet_count !== undefined && locked.length >= s.sheet_count) {
      return { tone: 'warn', text: `Bảng đã áp dụng nhưng chưa báo giá được: sheet ${locked.join(', ')} đang khóa báo giá.` };
    }
    return locked.length > 0
      ? { tone: 'warn', text: `Bảng giá này đang dùng để báo giá, trừ sheet ${locked.join(', ')} (đang khóa báo giá).` }
      : { tone: 'ok', text: 'Bảng giá này đang được dùng để báo giá.' };
  }
  if (s.batch_status === 'APPROVED') return { tone: 'ok', text: 'Đã duyệt, chờ áp dụng' };
  if (s.batch_status === 'PENDING_REVIEW') {
    return s.ready_to_approve
      ? { tone: 'ok', text: 'Đủ điều kiện duyệt' }
      : { tone: 'warn', text: work ? `Chờ duyệt · còn ${work}` : `Chờ duyệt · còn ${s.blockers.length} việc` };
  }
  return { tone: 'info', text: formatBatchStatus(s.batch_status) };
}

/** Thanh trên cùng: tên đại lý, file gốc, các nút; hẹp thì nút xuống dòng */
function ChatHeader({
  partner,
  fileName,
  version,
  batchCode,
  onBack,
  children,
}: {
  partner: string;
  fileName: string;
  version?: number | null;
  batchCode: string;
  onBack: () => void;
  children?: React.ReactNode;
}) {
  const file = fileName.normalize('NFC');
  const title = useRef<HTMLHeadingElement>(null);
  // FOCUS-4: mở bảng từ danh sách thì nút vừa bấm biến mất; đưa focus tới tên đại lý để đi tiếp bằng bàn phím
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  return (
    // Dính ngay dưới thanh đầu trang (biến do useStickyHeaderVar đo), không dính top-0 rồi bị thanh đó che
    <div className="sticky top-[var(--app-header-h,0px)] z-10 -mx-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-slate-50/95 px-2 py-3 backdrop-blur">
      <div className="flex min-w-0 flex-1 basis-60 items-center gap-2">
        <Button variant="icon" type="button" aria-label="Về danh sách" title="Về danh sách" onClick={onBack}>
          <ArrowLeft className="size-4" />
        </Button>
        <div className="min-w-0">
          <h2 ref={title} tabIndex={-1} className="truncate text-base font-semibold leading-6 text-slate-900 outline-none">
            {partner}
          </h2>
          <p className="flex min-w-0 items-center gap-1 text-xs leading-5 text-slate-500" title={`${file} · ${batchCode}`}>
            <Paperclip aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{file}</span>
            {version ? <span className="shrink-0">· bản {version}</span> : null}
          </p>
        </div>
      </div>
      {children && <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

function AssistantChat({
  batchId,
  onBack,
  onOpenDetail,
  onOpenRates,
  onNotify,
}: {
  batchId: string;
  onBack: () => void;
  onOpenDetail: () => void;
  onOpenRates: () => void;
  onNotify: (n: ToastNotice) => void;
}) {
  const assistant = useAssistantSummary(batchId);
  const clar = useBatchClarifications(batchId);
  const batchSummary = useBatchSummary(batchId);
  const rules = useSheetRules(batchId);
  // null: bảng đóng. Bảng chỉ mở khi cần, để hội thoại có đủ bề ngang
  const [table, setTable] = useState<TableFocus | null>(null);
  const showTable = (sheet = '', cell?: string) => setTable((t) => ({ sheet, cell, n: (t?.n ?? 0) + 1 }));
  const [editing, setEditing] = useState('');
  const { refetch } = assistant;
  const keepFocus = useFocusRescue();

  // Trả lời hay xác nhận xong thì danh sách việc còn lại phải tính lại ở máy chủ
  useEffect(() => {
    if (clar.dataUpdatedAt || batchSummary.dataUpdatedAt) void refetch();
  }, [clar.dataUpdatedAt, batchSummary.dataUpdatedAt, refetch]);

  const s = assistant.data;
  if (assistant.isLoading) return <p role="status" className="text-sm text-slate-500">Đang mở bảng giá…</p>;
  if (assistant.error || !s) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm font-semibold text-rose-700">
          Không mở được bảng giá này: {assistant.error instanceof Error ? assistant.error.message : 'lỗi không xác định'}
        </p>
        <Button variant="secondary" type="button" onClick={onBack}>
          ← Về danh sách
        </Button>
      </div>
    );
  }

  if (NOT_READ.includes(s.batch_status)) {
    return (
      <NotReadChat
        batchId={batchId}
        partner={s.partner_name ?? 'Đại lý'}
        version={s.version_number}
        batchCode={s.batch_code}
        fileName={s.source_filename ?? s.batch_code}
        interrupted={s.batch_status === 'INGESTING'}
        onBack={onBack}
        onOpenDetail={onOpenDetail}
        onNotify={onNotify}
      />
    );
  }

  const questions = clar.data?.questions ?? [];
  const interview = buildInterview(questions, rules.data);
  const askSupplier = supplierQuestions(questions);
  // Câu theo sheet xem lại ở từng sheet; ở đây chỉ còn câu chung của file
  // Câu AI hỏi theo sheet không hiện lại ở phần sheet sau khi trả lời, nên xem lại ở đây
  const answered = answeredQuestions(questions).filter(
    (q) => !q.target_sheet || q.question_key.startsWith('REMOTE_ZIP_GROUP:') || isAuditQuestion(q),
  );
  const findings = pendingFindings(batchSummary.data);
  const editable = s.batch_status === 'PENDING_REVIEW';
  // Bảng đã duyệt: câu AI hỏi vẫn trả lời / sửa được (máy chủ áp lại vào bảng, có ghi lịch sử)
  const lateAi = ['APPROVED', 'SCHEDULED', 'ACTIVE'].includes(s.batch_status);
  const lateAiOpen = lateAi ? questions.filter((q) => q.status === 'OPEN' && isAuditQuestion(q)) : [];
  const quoteHolds = aiQuoteHolds(questions);
  const taxOpen = interview.sheets.some((sh) => sh.open.some((q) => q.category === 'VAT' || q.category === 'FUEL'));
  const detailBlockers = s.blockers.filter((b) => !blockerInChat(b, taxOpen) && !(b.code === 'REMOTE_ZIPS' && interview.remote.length > 0));
  const lockedNow = Array.from(new Set([...interview.sheets.filter((x) => x.locked).map((x) => x.sheet), ...askSupplier.map((q) => q.sheet || 'chung của file')]));
  const state = summaryState(s, workLeft(interview.openCount, findings.length, s.blockers), lockedNow);
  // Biên bản chỉ xuất khi bảng đã chỉnh xong (đủ điều kiện duyệt) hoặc đã duyệt; máy chủ cũng chặn như vậy
  const exportReady = s.ready_to_approve || ['APPROVED', 'ACTIVE', 'SCHEDULED', 'SUPERSEDED'].includes(s.batch_status);

  return (
    <div ref={keepFocus} className="mx-auto w-full max-w-3xl xl:max-w-5xl 2xl:max-w-7xl">
      <div className="flex flex-col gap-4 pb-24">
        <ChatHeader
          partner={s.partner_name ?? 'Đại lý'}
          fileName={s.source_filename ?? s.batch_code}
          version={s.version_number}
          batchCode={s.batch_code}
          onBack={onBack}
        >
          <Button variant="secondary" type="button" onClick={() => showTable()}>
            Xem bảng giá ({s.total_items.toLocaleString('vi-VN')})
          </Button>
          <Button variant="secondary" type="button" onClick={onOpenDetail}>
            Màn chi tiết
          </Button>
          <Button
            variant="secondary"
            type="button"
            aria-disabled={!exportReady}
            className={exportReady ? undefined : 'opacity-60'}
            title={
              exportReady
                ? 'Một file .md: máy/AI đã hỏi gì, trả lời gì, áp dụng gì và bảng giá All-in cuối cùng (để đưa AI khác đối chiếu)'
                : 'Xử lý hết các việc ở mục "Trước khi duyệt còn" rồi mới tải được biên bản'
            }
            onClick={() =>
              exportReady
                ? window.location.assign(`/api/v1/intake/batches/${batchId}/qa-log?format=md`)
                : onNotify({ type: 'info', message: 'Chưa tải được biên bản: bảng giá còn việc chưa xong. Xử lý hết các mục ở "Trước khi duyệt còn" (cuối trang) rồi tải lại.' })
            }
          >
            Tải biên bản
          </Button>
        </ChatHeader>

        <div className="flex flex-col gap-4" aria-live="polite">
          {/* Trả lời xong câu cuối thì focus về đây (nghe được còn bao nhiêu việc), không rơi về đầu trang */}
          <section aria-label="Tóm tắt bảng giá" tabIndex={-1} data-focus-fallback className={`${CARD} outline-none`}>
            <p className={`flex items-start gap-2 font-semibold ${STATUS_TEXT[state.tone]}`}>
              <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${STATUS_DOT[state.tone]}`} />
              {state.text}
            </p>
            <p className="mt-1 max-w-[80ch] text-slate-700">
              Em đọc được <b className="tabular-nums">{s.total_items.toLocaleString('vi-VN')}</b> giá trong{' '}
              <b className="tabular-nums">{s.sheet_count}</b> sheet của <b>{s.partner_name ?? 'đại lý'}</b>
              {s.effective_from ? `, áp dụng từ ${formatPlainDate(s.effective_from)}` : ''}
              {s.effective_to ? ` đến ${formatPlainDate(s.effective_to)}` : ''}.
            </p>
            {s.diff && (
              <p className="mt-3 text-xs text-slate-500" title={`Mã bảng: ${s.diff.baseline_batch_code}`}>
                So với bản {s.diff.baseline_version} đang dùng:
              </p>
            )}
            <div className={`${s.diff ? 'mt-2' : 'mt-3'} flex flex-wrap items-center gap-2`}>
              {diffChips(s.diff).map((c) => (
                <span key={c.text} className={`rounded-full border px-2 py-0.5 text-xs ${TONE[c.tone]}`}>
                  {c.text}
                </span>
              ))}
            </div>
            {readingText(s.reading).map((line) => (
              <p key={line} className="mt-3 text-xs text-slate-600">
                {line}
              </p>
            ))}
            {editable && s.reading?.ai_status === 'MISSING_KEY' && (
              <AiRereadButton batchId={batchId} fileName={s.source_filename ?? ''} onNotify={onNotify} />
            )}
            {quoteHolds.length > 0 && (
              <ul aria-label="Báo giá đang khóa" className="mt-3 space-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {quoteHolds.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
            {s.autofilled_answers > 0 && (
              <p className="mt-3 text-xs text-slate-600">
                Em đã điền sẵn {s.autofilled_answers} câu theo cách anh/chị trả lời lần trước cho đại lý này. Xem lại ở màn chi tiết nếu cần.
              </p>
            )}
            {s.batch_status === 'ACTIVE' && (
              <Button variant="secondary" type="button" className="mt-4" onClick={onOpenRates}>
                Xem bảng giá đang dùng →
              </Button>
            )}
          </section>

          {editable && interview.general.length > 0 && (
            <section className={`space-y-3 ${CARD}`} aria-label="Việc chung của file">
              <p className="font-semibold text-slate-900">Việc chung của cả file ({interview.general.length})</p>
              {interview.general.map((q) => (
                <QuestionCard key={q.id} batchId={batchId} question={q} index={0} onNotify={onNotify} />
              ))}
            </section>
          )}

          {lateAiOpen.length > 0 && (
            <section className={`space-y-3 ${CARD}`} aria-label="Câu AI hỏi còn mở">
              <p className="font-semibold text-slate-900">Câu AI hỏi chưa trả lời ({lateAiOpen.length})</p>
              <p className="text-xs text-slate-600">Bảng đã duyệt nhưng vẫn trả lời được. Câu trả lời được áp ngay vào bảng giá này.</p>
              {lateAiOpen.map((q) => (
                <QuestionCard key={q.id} batchId={batchId} question={q} index={0} onNotify={onNotify} />
              ))}
            </section>
          )}

          {editable && interview.remote.length > 0 && (
            <section className={`space-y-3 ${CARD}`} aria-label="Phí vùng xa theo mã ZIP">
              <p className="font-semibold text-slate-900">Phí vùng xa theo mã ZIP ({interview.remote.length} nhóm)</p>
              <RemoteBatchPanel key={batchId} batchId={batchId} questions={interview.remote} onNotify={onNotify} />
            </section>
          )}

          <SheetInterview batchId={batchId} interview={interview} rules={rules.data} editable={editable} onNotify={onNotify} />

          {editable && interview.optional.length > 0 && (
            <section className={`space-y-2 ${CARD}`} aria-label="Điểm nên xem khác">
              <p className="font-semibold text-slate-900">Điểm nên xem khác ({interview.optional.length})</p>
              <p className="text-sm text-slate-600">
                Câu chung của cả file và của các sheet chỉ có phụ phí. Không bắt buộc để duyệt, nhưng nên xem trước khi báo giá.
              </p>
              <Optional batchId={batchId} questions={interview.optional} onNotify={onNotify} />
            </section>
          )}

          {editable && detailBlockers.length > 0 && (
            <div className={`space-y-3 ${CARD}`}>
              <p className="font-semibold text-slate-900">Việc làm ở màn chi tiết (cần bảng phụ phí để duyệt):</p>
              <ul className="list-disc space-y-1 pl-5 text-slate-800">
                {detailBlockers.map((b) => (
                  <li key={b.code}>{blockerText(b, taxOpen)}</li>
                ))}
              </ul>
              <Button variant="secondary" type="button" onClick={onOpenDetail}>
                Mở màn chi tiết
              </Button>
            </div>
          )}

          {editable && (
            <FindingsCard
              batchId={batchId}
              findings={findings}
              partnerName={s.partner_name}
              onShowSheet={showTable}
              onOpenDetail={onOpenDetail}
              onNotify={onNotify}
            />
          )}

          {answered.length > 0 && (
            <details className={`${CARD} py-3`} open={Boolean(editing)}>
              <summary className="cursor-pointer font-semibold text-slate-900">
                {editable ? `Đã trả lời (${answered.length}) · xem lại trước khi duyệt` : `Câu đã trả lời (${answered.length})`}
              </summary>
              <ul className="mt-3 divide-y divide-slate-100">
                {answered.map((q) => (
                  <li key={q.id} className="py-2">
                    {editing === q.id ? (
                      <div className="space-y-2">
                        <QuestionCard batchId={batchId} question={q} index={0} onNotify={onNotify} onDone={() => setEditing('')} />
                        <Button variant="secondary" type="button" onClick={() => setEditing('')}>
                          Thôi, giữ như cũ
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 text-xs">
                          <p className="text-slate-600">
                            {q.target_sheet ? `${q.target_sheet}: ` : ''}
                            {q.question_vi}
                          </p>
                          <p className="mt-0.5 text-slate-900">
                            → <b>{q.answer_raw || 'đã xác nhận'}</b>
                            <span className="text-slate-500">
                              {q.status === 'AUTO_RESOLVED_BY_SKILL' || (q.answered_by || '').includes(' · theo ')
                                ? ' · tự điền theo lần trước'
                                : q.answered_by
                                  ? ` · ${answeredByText(q.answered_by)}`
                                  : ''}
                            </span>
                          </p>
                        </div>
                        {(editable || (lateAi && isAuditQuestion(q))) && !q.question_key.startsWith('REMOTE_ZIP_GROUP:') && (
                          <Button variant="link" type="button" onClick={() => setEditing(q.id)}>
                            Sửa
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <SupplierQuestionsCard
            list={askSupplier}
            partnerName={s.partner_name || 'đại lý'}
            filename={s.source_filename || ''}
            approved={!editable}
            onNotify={onNotify}
          />

          <BasicAllinCard batchId={batchId} />

          {(s.ready_to_approve || s.batch_status === 'APPROVED') && (
            <ApproveCard
              summary={s}
              onNotify={onNotify}
              onActivated={() => void refetch()}
              lockedSheets={Array.from(new Set(askSupplier.map((q) => q.sheet || 'chung của file')))}
              reuploadSheets={Array.from(new Set(askSupplier.filter((q) => !q.lateEditable).map((q) => q.sheet || 'chung của file')))}
            />
          )}

          {editable && !s.ready_to_approve && (
            <Bubble from="bot">
              <p className="font-semibold">Trước khi duyệt còn:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-700">
                {approvalTodo(s.blockers, taxOpen).map((t) => (
                  <li key={t.key}>{t.text}</li>
                ))}
              </ul>
            </Bubble>
          )}
        </div>
      </div>

      {table && (
        <Modal onClose={() => setTable(null)} side="drawer" className="flex !max-w-[min(72rem,94vw)] flex-col">
          <DraftTablePanel
            className="h-dvh rounded-none border-0"
            batchId={batchId}
            batchStatus={s.batch_status}
            focus={table}
            onOpenDetail={onOpenDetail}
            onClose={() => setTable(null)}
            Title={ModalTitle}
          />
        </Modal>
      )}
    </div>
  );
}

/** File chưa đọc được giá nào: nói rõ vì sao và cách làm tiếp, không báo "đọc được 0 giá". */
function NotReadChat({
  batchId,
  partner,
  version,
  batchCode,
  fileName,
  interrupted,
  onBack,
  onOpenDetail,
  onNotify,
}: {
  batchId: string;
  partner: string;
  version?: number | null;
  batchCode: string;
  fileName: string;
  interrupted: boolean;
  onBack: () => void;
  onOpenDetail: () => void;
  onNotify: (n: ToastNotice) => void;
}) {
  const reparse = useReparseBatchMutation();
  const { data: aiConfig } = useAiConfig();
  const aiOff = aiConfig?.enabled === false;
  const { data: batches = [] } = useBatches();
  const listed = batches.find((b) => b.id === batchId);
  const warning = listed?.ai_warning ?? null;
  // Máy chủ đang lưu file vừa nạp: chưa phải "bị đứt", đọc lại lúc này bị từ chối
  const saving = interrupted && Boolean(listed?.saving);
  const { refetch: refetchSummary } = useAssistantSummary(batchId);
  const listedStatus = listed?.batch_status;
  // Danh sách thấy bảng đã lưu xong: mở lại màn theo trạng thái mới
  useEffect(() => {
    if (interrupted && listedStatus && listedStatus !== 'INGESTING') void refetchSummary();
  }, [interrupted, listedStatus, refetchSummary]);
  const readAgain = async () => {
    try {
      const res = await reparse.mutateAsync(batchId);
      onNotify(
        res.ingestionMode === 'AI_UNAVAILABLE'
          ? { type: 'error', message: res.aiWarning || 'Vẫn chưa đọc được file. Kiểm tra lại cài đặt AI.' }
          : res.skippedEdits?.length
            ? { type: 'info', message: res.message }
            : { type: 'success', message: res.carriedEdits ? `Đã đọc lại file, giữ ${res.carriedEdits} chỗ đã sửa / đã duyệt.` : 'Đã đọc lại file.' },
      );
    } catch (err) {
      onNotify({ type: 'error', message: err instanceof Error ? err.message : 'Không đọc lại được.' });
    }
  };
  return (
    <div className="mx-auto w-full max-w-3xl xl:max-w-5xl 2xl:max-w-7xl">
      <div className="flex flex-col gap-4 pb-24">
        <ChatHeader partner={partner} fileName={fileName} version={version} batchCode={batchCode} onBack={onBack}>
          <Button variant="secondary" type="button" onClick={onOpenDetail}>
            Màn chi tiết
          </Button>
        </ChatHeader>
        <Bubble from="bot">
          {saving ? (
            <div role="status" className="space-y-2">
              <p className="font-semibold text-slate-900">Đang lưu file vừa nạp…</p>
              <p className="text-sm text-slate-700">File lớn mất tới khoảng một phút. Lưu xong màn này tự mở bảng, không cần đọc lại.</p>
            </div>
          ) : (
          <div role="alert" className="space-y-2">
            <p className="font-semibold text-rose-800">
              {interrupted ? 'Lần đọc trước bị đứt giữa chừng, bảng này chưa có giá nào.' : 'Em chưa đọc được giá nào từ file này.'}
            </p>
            <p className="text-sm text-slate-700">
              {interrupted
                ? 'File gốc vẫn còn. Bấm đọc lại để làm lại từ đầu.'
                : aiOff
                ? 'Ảnh và PDF cần AI để đọc, mà AI đang tắt. Bật AI ở mục "Cài đặt AI" (menu bên trái) rồi bấm đọc lại. File gốc đã lưu, không cần nạp lại.'
                : warning || 'Ảnh và PDF cần AI để đọc. Kiểm tra mục "Cài đặt AI" rồi bấm đọc lại. File gốc đã lưu, không cần nạp lại.'}
            </p>
            <Button variant="dark" type="button" disabled={reparse.isPending} onClick={() => void readAgain()}>
              {reparse.isPending ? 'Đang đọc lại… (15–30 giây)' : interrupted ? 'Đọc lại' : 'Cho AI đọc lại'}
            </Button>
          </div>
          )}
        </Bubble>
      </div>
    </div>
  );
}
