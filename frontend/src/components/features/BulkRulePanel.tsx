'use client';

import { Button, Checkbox } from '@/components/ui';
import { useState } from 'react';
import { useBulkReviewRulesMutation } from '@/hooks/usePricingQueries';
import { groupIdenticalRules, hasTiers, placesOf, sourceText } from '@/lib/group-rules';
import type { BatchSummaryResponse, ToastNotice } from '@/types/pricing';
import { useConfirm } from '@/components/blocks/ConfirmDialog';
import { checkNumberReason } from './PolicyRuleActions';
import { formatSurchargeWithMin } from '@/lib/money';

type PolicyRule = BatchSummaryResponse['mandatory_surcharges'][number];

const amountText = (rule: PolicyRule) => {
  const money = rule.surcharge_amount > 0
    ? formatSurchargeWithMin(rule.surcharge_amount, rule.surcharge_unit, rule.currency, rule.min_surcharge_amount)
    : 'không có số tiền';
  return hasTiers(rule.tiers_json) ? `${money}, có nhiều bậc: mở từng khoản để xem` : money;
};

/** Cùng điều kiện máy chủ dùng khi từ chối duyệt: nói trước để người nhập khỏi bấm rồi mới biết */
const holdOnlyReason = (rule: PolicyRule) => {
  if (rule.rule_category === 'UNSUPPORTED_RULE') return 'chưa có công thức tự tính';
  return rule.surcharge_amount > 0 || hasTiers(rule.tiers_json) ? '' : 'không có số tiền';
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
  const confirm = useConfirm();
  const bulk = useBulkReviewRulesMutation();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [skipped, setSkipped] = useState<Array<{ id: string; name: string; reason: string }>>([]);

  const all = groups.flatMap(([, rules]) => rules);
  // Khoản giống hệt nhau ở nhiều sheet chỉ hiện một dòng, nằm trong nhóm xuất hiện đầu tiên
  const merged = groupIdenticalRules(all);
  const shown = groups
    .map(([group, rules]): [string, PolicyRule[][]] => [group, merged.filter((same) => rules.includes(same[0]))])
    .filter(([, entries]) => entries.length > 0);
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
    const flagged = all.filter((r) => picked.has(r.id) && checkNumberReason(r.notes)).length;
    const question = status === 'APPROVED'
      ? `Duyệt ${chosen.length} khoản đã chọn? Số tiền đang hiện sẽ được dùng khi báo giá.${
          flagged ? ` Trong đó ${flagged} khoản có số dễ nhầm (⚠ Cần kiểm số): hãy chắc đã đối chiếu với file gốc.` : ''
        }`
      : `Giữ lại ${chosen.length} khoản đã chọn? Chúng chưa được dùng để báo giá.`;
    if (!(await confirm(question, { confirmLabel: status === 'APPROVED' ? 'Duyệt' : 'Giữ lại' }))) return;
    setError('');
    setSkipped([]);
    const result = { updated: 0, skipped: [] as Array<{ id: string; name: string; reason: string }> };
    try {
      // Máy chủ nhận tối đa 500 khoản mỗi lần
      for (let from = 0; from < chosen.length; from += 500) {
        const part = await bulk.mutateAsync({ batchId, rule_ids: chosen.slice(from, from + 500), rule_status: status });
        result.updated += part.updated;
        result.skipped.push(...part.skipped);
      }
      setPicked(new Set());
      setSkipped(result.skipped);
      onNotify({
        type: result.skipped.length ? 'error' : 'success',
        message: `Đã ${status === 'APPROVED' ? 'duyệt' : 'giữ lại'} ${result.updated} khoản${
          result.skipped.length ? `, ${result.skipped.length} khoản chưa duyệt được (xem danh sách)` : ''
        }.`,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Không cập nhật được.';
      // Lượt trước đã lưu thì phải nói ra, kẻo người nhập tưởng chưa khoản nào được duyệt
      setSkipped(result.skipped);
      setError(result.updated > 0
        ? `Đã ${status === 'APPROVED' ? 'duyệt' : 'giữ lại'} ${result.updated} khoản, phần còn lại chưa cập nhật được: ${reason}`
        : reason);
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

      {all.length > 1 && (
        <label className="flex items-center gap-2 px-3 font-bold">
          <Checkbox
            checked={all.every((r) => picked.has(r.id))}
            onChange={(e) => setMany(all.map((r) => r.id), e.target.checked)}
          />
          Chọn tất cả {all.length} khoản
        </label>
      )}

      <div className="max-h-[19rem] overflow-y-auto rounded-lg border border-slate-200">
        {shown.map(([group, entries]) => {
          const ids = entries.flat().map((r) => r.id);
          return (
            <div key={group}>
              <label className="sticky top-0 flex items-center gap-2 border-b border-slate-200 bg-slate-100 px-3 py-1.5 font-bold">
                <Checkbox
                  checked={ids.every((id) => picked.has(id))}
                  onChange={(e) => setMany(ids, e.target.checked)}
                />
                {group}: chọn cả {ids.length} khoản
              </label>
              {entries.map((same) => {
                const rule = same[0];
                const sameIds = same.map((r) => r.id);
                return (
                  <label key={rule.id} className="flex gap-2 border-b border-slate-100 px-3 py-2 hover:bg-slate-50">
                    <Checkbox
                      className="mt-0.5"
                      checked={sameIds.every((id) => picked.has(id))}
                      onChange={(e) => setMany(sameIds, e.target.checked)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-slate-900">
                        {rule.commodity_name_vi || rule.commodity_code || 'Quy tắc'}
                      </span>
                      {rule.notes && (
                        <span className="block whitespace-pre-wrap text-slate-600">{sourceText(rule)}</span>
                      )}
                      <span className="block text-[11px] text-slate-500">
                        {same.length > 1 && <strong className="text-slate-800">Giống nhau ở {same.length} chỗ: </strong>}
                        {placesOf(same)} · Số máy đọc được:{' '}
                        <strong className="tabular-nums text-slate-800">{amountText(rule)}</strong>
                      </span>
                      {holdOnlyReason(rule) && (
                        <span className="block text-[11px] font-semibold text-amber-800">
                          Chỉ Giữ lại được: {holdOnlyReason(rule)}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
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
