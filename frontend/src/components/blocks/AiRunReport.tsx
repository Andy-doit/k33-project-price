'use client';

import { Table } from '@radix-ui/themes';
import { formatStoredUtc } from '@/lib/datetime';
import type { AiRunRecord, UploadResponse } from '@/types/pricing';

const usd = (value: number | null) =>
  value === null ? 'Chưa tính được' : `$${value.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 })}`;
const seconds = (ms: number) => `${Math.round(ms / 1000).toLocaleString('vi-VN')} giây`;
const count = (n: number) => n.toLocaleString('vi-VN');

/** Ảnh/PDF không có sheet: AI đọc thẳng cả file, nên không nói "0 sheet". */
export function quality(run: AiRunRecord, wholeFile = false): string {
  const sheets = wholeFile
    ? 'AI đọc trực tiếp cả file ảnh/PDF'
    : `AI đọc được ${run.sheetsRead} sheet${run.sheetsFailed ? `, hỏng ${run.sheetsFailed}` : ''}`;
  return `${sheets} · ${count(run.aiRules)} ghi chú/phụ phí AI trích ra · ${count(run.totalRows)} dòng giá · ${run.blockerFindings} lỗi phải xử lý, ${run.otherFindings} cảnh báo`;
}

/** Số đo của lần AI vừa đọc file, và các lần đã chạy trên cùng file để so model. */
export function AiRunReport({ result }: { result: UploadResponse }) {
  const run = result.aiRun;
  const history = result.aiRuns ?? [];
  if (!run) return null;
  const failed = run.calls > 0 && run.failedCalls === run.calls;

  return (
    <section aria-label="Kết quả chạy AI" className="rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
      <h3 className="font-bold text-slate-900">
        {run.model}
        {!run.applied && <span className="ml-2 font-medium text-amber-800">Chạy thử — bảng giá giữ nguyên</span>}
      </h3>
      {failed && (
        <p role="alert" className="text-rose-800">
          Mọi lượt gọi AI đều lỗi ({result.aiWarning || run.status}). Kiểm tra key và số dư của nhà cung cấp.
        </p>
      )}
      <dl className="grid grid-cols-3 gap-2 tabular-nums">
        <div>
          <dt className="text-slate-500">Token vào / ra</dt>
          <dd className="font-bold text-slate-900">
            {count(run.inputTokens)} / {count(run.outputTokens)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Chi phí ước tính</dt>
          <dd className="font-bold text-slate-900">{usd(run.costUsd)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Thời gian</dt>
          <dd className="font-bold text-slate-900">{seconds(run.durationMs)}</dd>
        </div>
      </dl>
      <p className="text-slate-700">
        {quality(run, result.ingestionMode === 'AI_VISION')}
        {run.failedCalls > 0 && !failed ? ` · ${run.failedCalls}/${run.calls} lượt gọi lỗi` : ''}
      </p>

      {history.length > 1 && (
        <Table.Root size="1" variant="surface">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell>Các lần chạy file này</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell className="text-right">Chi phí</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell className="text-right">Thời gian</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell className="text-right">Sheet hỏng</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell className="text-right">Ghi chú AI</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body className="tabular-nums">
            {history.map((h, i) => (
              <Table.Row key={`${h.at}-${i}`}>
                <Table.Cell>
                  <div className="font-medium">{h.model}</div>
                  <div className="text-[11px] text-slate-500">{formatStoredUtc(h.at)}</div>
                </Table.Cell>
                <Table.Cell className="text-right">{usd(h.costUsd)}</Table.Cell>
                <Table.Cell className="text-right">{seconds(h.durationMs)}</Table.Cell>
                <Table.Cell className="text-right">{h.sheetsFailed}</Table.Cell>
                <Table.Cell className="text-right">{count(h.aiRules)}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      )}
    </section>
  );
}
