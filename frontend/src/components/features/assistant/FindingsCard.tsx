'use client';

import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui';
import { useFindingReviewMutation } from '@/hooks/usePricingQueries';
import { ANSWER_IN_STEP1 } from '@/components/features/FindingsPanel';
import { BIG_DROP_PERCENT, groupFindings, kgText, supplierQuestion, type DropRow, type FindingGroup } from '@/lib/assistant';
import type { BatchSummaryResponse, ToastNotice } from '@/types/pricing';

type Finding = NonNullable<BatchSummaryResponse['validator_findings']>[number];
type Confirm = (list: Finding[], label: string) => Promise<void>;

interface Props {
  batchId: string;
  findings: Finding[];
  partnerName?: string | null;
  /** Mở bảng giá ở sheet đó, chỉ vào ô của cảnh báo */
  onShowSheet: (sheet: string, cell?: string) => void;
  onOpenDetail: () => void;
  onNotify: (notice: ToastNotice) => void;
}

const SHOWN_LINES = 4;
const money = (v: number | null) => (v === null ? '—' : v.toLocaleString('vi-VN'));

/**
 * Cảnh báo phải xác nhận, gom theo sheet. Giá giảm hiện thành một bảng nhỏ để nhìn hết con số
 * rồi xác nhận cả nhóm; ô lệch lớn phải xem riêng. Máy chủ vẫn ghi xác nhận cho từng ô.
 */
export function FindingsCard({ batchId, findings, partnerName, onShowSheet, onOpenDetail, onNotify }: Props) {
  const review = useFindingReviewMutation();
  const [error, setError] = useState('');
  /** Trình duyệt không cho chép (trang http): hiện câu hỏi để người dùng tự chép */
  const [manual, setManual] = useState<{ id: string; text: string } | null>(null);
  if (findings.length === 0) return null;
  const groups = groupFindings(findings);

  const confirm: Confirm = async (list, label) => {
    setError('');
    try {
      await review.mutateAsync({ batchId, keys: list.map((f) => f.key), done: true });
      onNotify({ type: 'success', message: `Đã xác nhận ${label}` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không ghi được xác nhận.');
    }
  };

  const copyQuestion = async (group: FindingGroup) => {
    const text = supplierQuestion(group, partnerName);
    setManual(null);
    try {
      await navigator.clipboard.writeText(text);
      onNotify({ type: 'success', message: 'Đã chép câu hỏi. Dán vào Zalo hoặc email gửi đại lý.' });
    } catch {
      setManual({ id: group.id, text });
    }
  };

  return (
    <section aria-label="Cần xác nhận" className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
      <p className="font-semibold text-slate-900">
        Còn {findings.length} chỗ cần anh/chị xem rồi xác nhận
        {groups.length > 1 && <span className="font-normal text-slate-600"> · {groups.length} nhóm</span>}
      </p>
      {groups.some((g) => g.code === 'PRICE_DROP') && (
        <p className="max-w-[80ch] text-xs text-slate-700">
          Ô nặng hơn mà rẻ hơn: báo giá đang tạm dùng giá của mốc nhẹ hơn (cột &quot;Báo giá dùng&quot;) để không báo dưới giá vốn. Bấm
          &quot;Đúng như file&quot; thì báo giá dùng đúng giá trong file; nghi đại lý gõ nhầm thì chép câu hỏi gửi họ. Bảng chỉ duyệt được khi mọi ô đã xác nhận hoặc đã sửa.
        </p>
      )}
      <ul className="space-y-3">
        {groups.map((g) =>
          g.code === 'PRICE_DROP' ? (
            <DropGroup
              key={g.id}
              group={g}
              busy={review.isPending}
              onConfirm={confirm}
              onCopy={() => void copyQuestion(g)}
              manualText={manual?.id === g.id ? manual.text : null}
              onShow={(cell) => onShowSheet(g.sheetName, cell)}
            />
          ) : (
            g.findings.map((f) => (
              <OtherFinding
                key={f.key}
                finding={f}
                busy={review.isPending}
                onConfirm={() => void confirm([f], f.sheetName || f.titleVi)}
                onShow={() => onShowSheet(f.sheetName, f.cellAddress || undefined)}
                onOpenDetail={onOpenDetail}
              />
            ))
          ),
        )}
      </ul>
      <p className="text-xs text-slate-600">Giá nào sai thì sửa ở màn chi tiết trước, rồi mới xác nhận.</p>
      {error && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
    </section>
  );
}

function DropGroup({
  group,
  busy,
  onConfirm,
  onCopy,
  manualText,
  onShow,
}: {
  group: FindingGroup;
  busy: boolean;
  onConfirm: Confirm;
  onCopy: () => void;
  manualText: string | null;
  onShow: (cell: string) => void;
}) {
  const normal = group.drops.filter((d) => !d.lookAlone);
  const alone = group.drops.filter((d) => d.lookAlone);
  return (
    <li className="space-y-2 rounded-lg border border-amber-200 bg-white px-3 py-2.5">
      <p className="font-semibold text-slate-900">
        {group.sheetName} · {group.drops.length} mức cân nặng hơn mà giá rẻ hơn
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs tabular-nums">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="py-1 pr-2 font-semibold">Ô</th>
              <th className="py-1 pr-2 font-semibold">Cân</th>
              <th className="py-1 pr-2 text-right font-semibold">Giá trong file</th>
              <th className="py-1 pr-2 text-right font-semibold">Báo giá dùng</th>
              <th className="py-1 pr-2 text-right font-semibold">Thấp hơn</th>
              <th className="py-1">
                <span className="sr-only">Thao tác</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {group.drops.map((d) => (
              <DropLine key={d.finding.key} row={d} busy={busy} onConfirm={onConfirm} onShow={onShow} />
            ))}
          </tbody>
        </table>
      </div>
      {alone.length > 0 && (
        <p className="text-xs text-rose-800">
          {alone.length} ô tô đỏ thấp hơn từ {BIG_DROP_PERCENT}% hoặc có thể là giá mỗi kg: bấm &quot;Xem&quot; đối chiếu file rồi xác
          nhận riêng từng ô.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {normal.length > 0 && (
          <Button
            variant="primary"
            type="button"
            disabled={busy}
            onClick={() => void onConfirm(normal.map((d) => d.finding), `${normal.length} ô ở ${group.sheetName}`)}
          >
            Đúng như file ({normal.length} ô)
          </Button>
        )}
        <Button variant="secondary" type="button" onClick={onCopy}>
          Chép câu hỏi gửi đại lý
        </Button>
      </div>
      {manualText && (
        <label className="block space-y-1 text-xs text-slate-700">
          <span>Trình duyệt không cho tự chép. Bôi đen đoạn dưới rồi bấm Ctrl+C:</span>
          <textarea
            name="copy-text"
            readOnly
            rows={Math.min(8, manualText.split('\n').length)}
            value={manualText}
            onFocus={(e) => e.currentTarget.select()}
            autoFocus
            className="w-full rounded-md border border-slate-300 bg-slate-50 p-2 font-sans text-xs"
          />
        </label>
      )}
    </li>
  );
}

function DropLine({ row, busy, onConfirm, onShow }: { row: DropRow; busy: boolean; onConfirm: Confirm; onShow: (cell: string) => void }) {
  return (
    <tr className={`border-t border-slate-100 ${row.lookAlone ? 'bg-rose-50' : ''}`}>
      <td className="py-1 pr-2 font-mono">{row.cell}</td>
      <td className="whitespace-nowrap py-1 pr-2">{kgText(row.weight)} kg</td>
      <td className="py-1 pr-2 text-right">{money(row.rate)}</td>
      <td
        className="py-1 pr-2 text-right font-semibold text-slate-900"
        title={row.prevCell ? `Giá ô ${row.prevCell} (${kgText(row.prevWeight)} kg)` : undefined}
      >
        {money(row.prevRate)}
      </td>
      <td className={`py-1 pr-2 text-right ${row.lookAlone ? 'font-semibold text-rose-700' : ''}`}>
        {row.dropPercent === null ? '—' : `${row.dropPercent.toLocaleString('vi-VN')}%`}
        {row.perKg && <span className="block font-normal">có thể là giá/kg</span>}
      </td>
      <td className="py-1 pl-2 pr-1">
        <div className="flex items-center justify-end gap-3 whitespace-nowrap">
          <Button variant="link" size="1" type="button" aria-label={`Xem ô ${row.cell} trong bảng`} onClick={() => onShow(row.cell)}>
            Xem
          </Button>
          {row.lookAlone && (
            <Button
              variant="link"
              size="1"
              type="button"
              disabled={busy}
              aria-label={`Ô ${row.cell} đúng như file`}
              onClick={() => void onConfirm([row.finding], `ô ${row.cell}`)}
            >
              Đúng như file
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}

function OtherFinding({
  finding: f,
  busy,
  onConfirm,
  onShow,
  onOpenDetail,
}: {
  finding: Finding;
  busy: boolean;
  onConfirm: () => void;
  onShow: () => void;
  onOpenDetail: () => void;
}) {
  const lines = f.detailVi.split('; ');
  const inStep1 = ANSWER_IN_STEP1.has(f.code);
  return (
    <li className="space-y-1.5 rounded-lg border border-amber-200 bg-white px-3 py-2.5">
      <div className="font-semibold text-slate-900">
        {f.sheetName ? `${f.sheetName} · ` : ''}
        {f.titleVi}
      </div>
      <ul className="space-y-0.5 text-xs tabular-nums text-slate-700">
        {lines.slice(0, SHOWN_LINES).map((line) => (
          <li key={line}>{line}</li>
        ))}
        {lines.length > SHOWN_LINES && <li className="text-slate-500">… và {lines.length - SHOWN_LINES} dòng nữa (bấm &quot;Xem trong bảng&quot;)</li>}
      </ul>
      <div className="flex flex-wrap gap-2 pt-1">
        {inStep1 ? (
          <p className="text-xs font-semibold text-slate-700">
            Trả lời ở câu hỏi của {f.sheetName ? `sheet ${f.sheetName}` : 'sheet này'} trong phần &quot;Từng sheet&quot; ở trên.
          </p>
        ) : (
          <Button variant="primary" type="button" disabled={busy} onClick={onConfirm}>
            Khớp file, xác nhận
          </Button>
        )}
        {f.sheetName && (
          <Button variant="secondary" type="button" onClick={onShow}>
            Xem trong bảng
          </Button>
        )}
      </div>
    </li>
  );
}
