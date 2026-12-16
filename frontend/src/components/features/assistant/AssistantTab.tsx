'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, Paperclip } from 'lucide-react';
import { Button, Modal, ModalTitle } from '@/components/ui';
import {
  useAiConfig,
  useAssistantSummary,
  useBatchClarifications,
  useBatchSummary,
  useBatches,
  useExpiringTables,
  useReparseBatchMutation,
  useUploadFileMutation,
  useUploadJobs,
} from '@/hooks/usePricingQueries';
import { TaxBatchPanel } from '@/components/features/TaxBatchPanel';
import { answeredQuestions, diffChips, pendingFindings, planQuestions } from '@/lib/assistant';
import { formatPlainDate } from '@/lib/datetime';
import { formatBatchStatus } from '@/lib/labels';
import type { ApprovalBlocker, ToastNotice } from '@/types/pricing';
import { QuestionCard } from './QuestionCard';
import { FindingsCard } from './FindingsCard';
import { ApproveCard } from './ApproveCard';
import { DraftTablePanel, type TableFocus } from './DraftTablePanel';
import { PartnerPickCard } from './PartnerPickCard';

interface Props {
  selectedBatchId: string;
  onSelectBatch: (batchId: string) => void;
  onOpenDetail: (batchId: string) => void;
  onOpenRates: () => void;
  onNotify: (notice: ToastNotice) => void;
}

/** Trợ lý bảng giá: nạp file, trả lời câu hỏi, xác nhận giá đổi và duyệt ngay trong hội thoại. */
export function AssistantTab({ selectedBatchId, onSelectBatch, onOpenDetail, onOpenRates, onNotify }: Props) {
  if (!selectedBatchId) return <AssistantHome onSelectBatch={onSelectBatch} onNotify={onNotify} />;
  return (
    <AssistantChat
      key={selectedBatchId}
      batchId={selectedBatchId}
      onBack={() => onSelectBatch('')}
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

function AssistantHome({ onSelectBatch, onNotify }: { onSelectBatch: (id: string) => void; onNotify: (n: ToastNotice) => void }) {
  const upload = useUploadFileMutation();
  const { data: jobs = [] } = useUploadJobs();
  const { data: batches = [] } = useBatches();
  const { data: expiring = [] } = useExpiringTables(7);
  const { data: aiConfig } = useAiConfig();
  const [watching, setWatching] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Giữ file đang đọc để hỏi đại lý rồi đọc lại khi máy chủ không tự nhận ra
  const sentFiles = useRef(new Map<string, File>());
  const [askPartner, setAskPartner] = useState<Array<{ id: string; file: File; reason: string }>>([]);

  // File vừa nạp đọc xong: một file thì mở hội thoại luôn, nhiều file thì để trong danh sách
  useEffect(() => {
    const done = jobs.filter((j) => watching.includes(j.id) && (j.status === 'DONE' || j.status === 'FAILED'));
    if (done.length === 0) return;
    setWatching((w) => w.filter((id) => !done.some((j) => j.id === id)));
    for (const j of done) {
      const file = sentFiles.current.get(j.id);
      sentFiles.current.delete(j.id);
      if (j.result) continue;
      if (file && /chọn nhà cung cấp/i.test(j.error ?? '')) {
        setAskPartner((list) => [...list, { id: j.id, file, reason: j.error ?? '' }]);
        continue;
      }
      onNotify({ type: 'error', message: `Không đọc được ${j.filename}: ${j.error ?? 'lỗi không xác định'}` });
    }
    const ok = done.filter((j) => j.result);
    // Còn file chờ chọn đại lý thì ở lại màn này, không thì thẻ hỏi mất khi chuyển sang hội thoại
    if (ok.length === 1 && watching.length === 1 && askPartner.length === 0) onSelectBatch(ok[0].result!.batchId);
    else if (ok.length > 0) onNotify({ type: 'success', message: `Đã đọc xong ${ok.length} file. Chọn bảng trong danh sách để làm tiếp.` });
  }, [jobs, watching, askPartner.length, onSelectBatch, onNotify]);

  const send = async (files: File[], partnerId = 'AUTO') => {
    setError('');
    const failed: string[] = [];
    for (const file of files) {
      try {
        const job = await upload.mutateAsync({ file, partnerId });
        sentFiles.current.set(job.id, file);
        setWatching((w) => [...w, job.id]);
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : 'không gửi được'}`);
      }
    }
    if (failed.length) setError(failed.join(' · '));
  };

  const reading = jobs.filter((j) => watching.includes(j.id));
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
        {reading.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-slate-700" aria-live="polite">
            {reading.map((j) => (
              <li key={j.id}>Đang đọc {j.filename}…</li>
            ))}
          </ul>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm font-semibold text-rose-700">
            {error}
          </p>
        )}
      </div>

      {askPartner.length > 0 && (
        <ul className="space-y-2" aria-label="File chưa biết đại lý">
          {askPartner.map((a) => (
            <PartnerPickCard
              key={a.id}
              file={a.file}
              reason={a.reason}
              busy={upload.isPending}
              onSend={(partnerId) => {
                setAskPartner((list) => list.filter((x) => x.id !== a.id));
                void send([a.file], partnerId);
              }}
              onDrop={() => setAskPartner((list) => list.filter((x) => x.id !== a.id))}
            />
          ))}
        </ul>
      )}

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
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-slate-600">Xin đại lý file mới rồi thả vào ô ở trên.</p>
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-bold text-slate-900">Bảng giá đang chờ duyệt</h2>
        {waiting.length === 0 ? (
          <p className="text-sm text-slate-500">Không có bảng nào đang chờ.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {waiting.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => onSelectBatch(b.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-slate-50"
                >
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">{b.partner_name}</span>
                    <span className="block text-xs text-slate-500">
                      {b.source_filename ?? b.batch_code} · {b.total_rows_extracted.toLocaleString('vi-VN')} giá
                    </span>
                  </span>
                  <span
                    className={`shrink-0 text-xs font-semibold ${
                      b.batch_status === 'APPROVED' ? 'text-emerald-700' : NOT_READ.includes(b.batch_status) ? 'text-rose-700' : 'text-amber-700'
                    }`}
                  >
                    {b.batch_status === 'APPROVED' ? 'Đã duyệt, chờ áp dụng' : NOT_READ.includes(b.batch_status) ? 'Chưa đọc được' : 'Đang chờ'} →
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
const DETAIL_BLOCKERS: ApprovalBlocker['code'][] = ['ERROR_ROWS', 'SURCHARGE_RULES', 'REMOTE_ZIPS'];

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

/** Dòng trạng thái đầu thẻ tóm tắt */
function summaryState(s: {
  batch_status: string;
  ready_to_approve: boolean;
  blockers: unknown[];
  effective_from?: string | null;
  effective_to?: string | null;
}): { tone: 'ok' | 'warn' | 'info'; text: string } {
  if (s.batch_status === 'ACTIVE') {
    const label = formatBatchStatus('ACTIVE', { effective_from: s.effective_from, effective_to: s.effective_to });
    return label.startsWith('Đang áp dụng') ? { tone: 'ok', text: 'Bảng giá này đang được dùng để báo giá.' } : { tone: 'warn', text: label };
  }
  if (s.batch_status === 'APPROVED') return { tone: 'ok', text: 'Đã duyệt, chờ áp dụng' };
  if (s.batch_status === 'PENDING_REVIEW') {
    return s.ready_to_approve
      ? { tone: 'ok', text: 'Đủ điều kiện duyệt' }
      : { tone: 'warn', text: `Chờ duyệt · còn ${s.blockers.length} việc` };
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
  return (
    <div className="sticky top-0 z-10 -mx-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-slate-50/95 px-2 py-3 backdrop-blur">
      <div className="flex min-w-0 flex-1 basis-60 items-center gap-2">
        <Button variant="icon" type="button" aria-label="Về danh sách" title="Về danh sách" onClick={onBack}>
          <ArrowLeft className="size-4" />
        </Button>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold leading-6 text-slate-900">{partner}</p>
          <p className="flex min-w-0 items-center gap-1 text-xs leading-5 text-slate-500" title={`${file} · ${batchCode}`}>
            <Paperclip aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{file}</span>
            {version ? <span className="shrink-0">· bản {version}</span> : null}
          </p>
        </div>
      </div>
      {children && <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>}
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
  // null: bảng đóng. Bảng chỉ mở khi cần, để hội thoại có đủ bề ngang
  const [table, setTable] = useState<TableFocus | null>(null);
  const showTable = (sheet = '', cell?: string) => setTable((t) => ({ sheet, cell, n: (t?.n ?? 0) + 1 }));
  const [editing, setEditing] = useState('');
  const { refetch } = assistant;

  // Trả lời hay xác nhận xong thì danh sách việc còn lại phải tính lại ở máy chủ
  useEffect(() => {
    if (clar.dataUpdatedAt || batchSummary.dataUpdatedAt) void refetch();
  }, [clar.dataUpdatedAt, batchSummary.dataUpdatedAt, refetch]);

  const s = assistant.data;
  if (assistant.isLoading) return <p className="text-sm text-slate-500">Đang mở bảng giá…</p>;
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

  const plan = planQuestions(clar.data?.questions ?? []);
  const answered = answeredQuestions(clar.data?.questions ?? []);
  const findings = pendingFindings(batchSummary.data);
  const editable = s.batch_status === 'PENDING_REVIEW';
  const taxOpen = plan.taxGroups.length > 0 || plan.inline.some((q) => q.category === 'VAT' || q.category === 'FUEL');
  const detailBlockers = s.blockers.filter(
    (b) => DETAIL_BLOCKERS.includes(b.code) || (b.code === 'UNVERIFIED_TAX' && !taxOpen) || b.code === 'NO_ROWS',
  );
  let n = 0;
  const state = summaryState(s);

  return (
    <div className="mx-auto w-full max-w-3xl xl:max-w-5xl 2xl:max-w-7xl">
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
            Màn chi tiết <ExternalLink aria-hidden className="size-3.5" />
          </Button>
        </ChatHeader>

        <div className="flex flex-col gap-4" aria-live="polite">
          <section aria-label="Tóm tắt bảng giá" className={CARD}>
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
              <p className="mt-3 text-xs text-slate-500">
                So với bản đang dùng {s.diff.baseline_batch_code} (bản {s.diff.baseline_version}):
              </p>
            )}
            <div className={`${s.diff ? 'mt-2' : 'mt-3'} flex flex-wrap items-center gap-2`}>
              {diffChips(s.diff).map((c) => (
                <span key={c.text} className={`rounded-full border px-2 py-0.5 text-xs ${TONE[c.tone]}`}>
                  {c.text}
                </span>
              ))}
            </div>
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

          {editable &&
            plan.taxGroups.map((g) => (
              <section key={g.category} className={CARD}>
                <p className="mb-3 font-semibold text-slate-900">
                  {++n}. {g.category === 'VAT' ? 'VAT' : 'Phụ phí xăng dầu (PPXD)'} của {g.questions.length} sheet
                </p>
                <TaxBatchPanel batchId={batchId} category={g.category} questions={g.questions} onNotify={onNotify} />
              </section>
            ))}

          {editable && plan.inline.map((q) => <QuestionCard key={q.id} batchId={batchId} question={q} index={++n} onNotify={onNotify} />)}

          {editable && (plan.detail.length > 0 || detailBlockers.length > 0) && (
            <div className={`space-y-3 ${CARD}`}>
              <p className="font-semibold text-slate-900">Mấy việc này cần làm ở màn chi tiết (có bảng và ô gốc để đối chiếu):</p>
              <ul className="list-disc space-y-1 pl-5 text-slate-800">
                {plan.detail.map((q) => (
                  <li key={q.id}>
                    {q.target_sheet ? `${q.target_sheet}: ` : ''}
                    {q.question_vi}
                  </li>
                ))}
                {detailBlockers.map((b) => (
                  <li key={b.code}>{b.message}</li>
                ))}
              </ul>
              <Button variant="secondary" type="button" onClick={onOpenDetail}>
                Mở màn chi tiết <ExternalLink aria-hidden className="size-3.5" />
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
                                  ? ` · ${q.answered_by}`
                                  : ''}
                            </span>
                          </p>
                        </div>
                        {editable && !q.question_key.startsWith('REMOTE_ZIP_GROUP:') && (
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

          {(s.ready_to_approve || s.batch_status === 'APPROVED') && (
            <ApproveCard summary={s} onNotify={onNotify} onActivated={() => void refetch()} />
          )}

          {editable && !s.ready_to_approve && (
            <Bubble from="bot">
              <p className="font-semibold">Còn {s.blockers.length} việc trước khi duyệt:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-700">
                {s.blockers.map((b) => (
                  <li key={b.code}>{b.message}</li>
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
  const warning = batches.find((b) => b.id === batchId)?.ai_warning ?? null;
  const readAgain = async () => {
    try {
      const res = await reparse.mutateAsync(batchId);
      onNotify(
        res.ingestionMode === 'AI_UNAVAILABLE'
          ? { type: 'error', message: res.aiWarning || 'Vẫn chưa đọc được file. Kiểm tra lại cài đặt AI.' }
          : { type: 'success', message: 'Đã đọc lại file.' },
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
            Màn chi tiết <ExternalLink aria-hidden className="size-3.5" />
          </Button>
        </ChatHeader>
        <Bubble from="bot">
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
        </Bubble>
      </div>
    </div>
  );
}
