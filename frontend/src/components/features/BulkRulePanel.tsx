'use client';

import { Button, Checkbox } from '@/components/ui';
import { useState } from 'react';
import { useBulkReviewRulesMutation } from '@/hooks/usePricingQueries';
import type { BatchSummaryResponse, ToastNotice } from '@/types/pricing';

type PolicyRule = BatchSummaryResponse['mandatory_surcharges'][number];

const amountText = (rule: PolicyRule) => {
  const money = rule.surcharge_amount > 0
    ? `${rule.surcharge_amount.toLocaleString('vi-VN')} ${rule.currency || 'VND'} (${rule.surcharge_unit})`
    : 'không có số tiền';
  return rule.tiers_json ? `${money}, có nhiều bậc: mở từng khoản để xem` : money;
};

/** Duyệt / giữ nhiều khoản một lần. Không chọn sẵn khoản nào: người nhập giá phải tự đánh dấu. */
export function BulkRulePanel({
  batchId,
  groups,
  onNotify,
}: {
  batchId: string;
  groups: Array<[string, PolicyRule[]]>;
  onNotify: (notice: ToastNotice) => void;
}) {
  const bulk = useBulkReviewRulesMutation();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [skipped, setSkipped] = useState<Array<{ id: string; name: string; reason: string }>>([]);

  const all = groups.flatMap(([, rules]) => rules);
  const chosen = all.filter((r) => picked.has(r.id)).map((r) => r.id);

  const setMany = (ids: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const run = async (status: 'APPROVED' | 'HOLD') => {
    const question = status === 'APPROVED'
      ? `Duyệt ${chosen.length} khoản đã chọn? Số tiền đang hiện sẽ được dùng khi báo giá.`
      : `Giữ lại ${chosen.length} khoản đã chọn? Chúng chưa được dùng để báo giá.`;
    if (!window.confirm(question)) return;
    setError('');
    setSkipped([]);
    try {
      const result = await bulk.mutateAsync({ batchId, rule_ids: chosen.slice(0, 500), rule_status: status });
      setPicked(new Set());
      setSkipped(result.skipped);
      onNotify({
        type: result.skipped.length ? 'error' : 'success',
        message: `Đã ${status === 'APPROVED' ? 'duyệt' : 'giữ lại'} ${result.updated} khoản${
          result.skipped.length ? `, ${result.skipped.length} khoản chưa duyệt được (xem danh sách)` : ''
        }.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không cập nhật được.');
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-slate-600">
        Đọc câu gốc và số tiền, đánh dấu các khoản đúng rồi bấm Duyệt. Khoản chưa chắc thì Giữ lại.
      </p>

      {skipped.length > 0 && (
        <div role="alert" className="max-h-24 overflow-y-auto rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
          Chưa duyệt được:
          <ul className="list-disc pl-4">
            {skipped.map((s) => (
              <li key={s.id}>
                {s.name}: {s.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="max-h-[19rem] overflow-y-auto rounded-lg border border-slate-200">
        {groups.map(([group, rules]) => {
          const ids = rules.map((r) => r.id);
          return (
            <div key={group}>
              <label className="sticky top-0 flex items-center gap-2 border-b border-slate-200 bg-slate-100 px-3 py-1.5 font-bold">
                <Checkbox
                  checked={ids.every((id) => picked.has(id))}
                  onChange={(e) => setMany(ids, e.target.checked)}
                />
                {group}: chọn cả {ids.length} khoản
              </label>
              {rules.map((rule) => (
                <label key={rule.id} className="flex gap-2 border-b border-slate-100 px-3 py-2 hover:bg-slate-50">
                  <Checkbox
                    className="mt-0.5"
                    checked={picked.has(rule.id)}
                    onChange={(e) => setMany([rule.id], e.target.checked)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-slate-900">
                      {rule.commodity_name_vi || rule.commodity_code || 'Quy tắc'}
                    </span>
                    {rule.notes && (
                      <span className="block whitespace-pre-wrap text-slate-600">{rule.notes.replace(/ ?[[][A-Z_]+[]]/g, '')}</span>
                    )}
                    <span className="block text-[11px] text-slate-500">
                      Sheet {rule.source_sheet_name || 'không rõ'}
                      {rule.source_row_index ? `, dòng ${rule.source_row_index}` : ''} · Số máy đọc được:{' '}
                      <strong className="tabular-nums text-slate-800">{amountText(rule)}</strong>
                    </span>
                  </span>
                </label>
              ))}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="success"
          type="button"
          disabled={chosen.length === 0 || bulk.isPending}
          onClick={() => void run('APPROVED')}
        >
          Duyệt {chosen.length} khoản
        </Button>
        <Button variant="secondary"
          type="button"
          disabled={chosen.length === 0 || bulk.isPending}
          onClick={() => void run('HOLD')}
        >
          Giữ lại {chosen.length} khoản
        </Button>
        {chosen.length > 500 && <span className="text-amber-800">Mỗi lần tối đa 500 khoản.</span>}
        {bulk.isPending && <span role="status">Đang cập nhật…</span>}
        {error && (
          <span role="alert" className="font-semibold text-rose-700">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
