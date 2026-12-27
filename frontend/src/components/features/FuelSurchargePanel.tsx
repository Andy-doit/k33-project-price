'use client';

import { Button, Input, Select } from '@/components/ui';
import { Table } from '@radix-ui/themes';
import React, { useState } from 'react';
import { Plus, CheckCircle2, Play, PauseCircle } from 'lucide-react';
import {
  usePartners,
  useFuelSurcharges,
  useCreateFuelSurchargeMutation,
  useFuelSurchargeActionMutation,
} from '@/hooks/usePricingQueries';
import { TableSkeletonRows, QueryErrorRow } from '@/components/primitives/TableSkeletonRows';
import { formatRegionName } from '@/lib/labels';
import { vnTodayIso } from '@/lib/datetime';
import { formatPercent, parsePercent } from '@/lib/money';

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  PENDING_REVIEW: { label: 'Chờ duyệt', cls: 'bg-amber-100 text-amber-800' },
  APPROVED: { label: 'Đã duyệt, chờ kích hoạt', cls: 'bg-blue-100 text-blue-800' },
  ACTIVE: { label: 'Đang kích hoạt', cls: 'bg-emerald-100 text-emerald-800' },
  HOLD: { label: 'Tạm giữ', cls: 'bg-rose-100 text-rose-800' },
  SUPERSEDED: { label: 'Đã thay thế', cls: 'bg-slate-200 text-slate-600' },
};

export function FuelSurchargePanel() {
  const { data: rules = [], isLoading, isError, error, refetch } = useFuelSurcharges();
  const createMutation = useCreateFuelSurchargeMutation();
  const approveMutation = useFuelSurchargeActionMutation('approve');
  const activateMutation = useFuelSurchargeActionMutation('activate');
  const holdMutation = useFuelSurchargeActionMutation('hold');

  const { data: partners = [] } = usePartners();
  const [partnerId, setPartnerId] = useState<string>('');
  const [accountCode, setAccountCode] = useState<string>('');
  const [serviceCode, setServiceCode] = useState<string>('');
  const [targetRegion, setTargetRegion] = useState<string>('ALL');
  const [ratePercent, setRatePercent] = useState<string>('');
  const [combinationMode, setCombinationMode] = useState<'UNRESOLVED' | 'OVERRIDE' | 'ADDITIVE' | 'EXCLUSIVE'>('OVERRIDE');
  const [effectiveFrom, setEffectiveFrom] = useState<string>(() => vnTodayIso());
  const [effectiveTo, setEffectiveTo] = useState<string>('');
  const [channel, setChannel] = useState<'FILE' | 'EMAIL' | 'ZALO' | 'NOTICE'>('ZALO');
  const [confirmationRef, setConfirmationRef] = useState<string>('');
  const [evidenceNotes, setEvidenceNotes] = useState<string>('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = parsePercent(ratePercent) ?? NaN;
    if (!partnerId || !Number.isFinite(pct) || pct < 0 || !confirmationRef.trim()) {
      setFeedback({ ok: false, text: 'Vui lòng chọn đối tác, nhập tỷ lệ % phụ phí xăng dầu và căn cứ xác nhận.' });
      return;
    }
    try {
      const res = await createMutation.mutateAsync({
        partner_id: partnerId,
        account_code: accountCode.trim() || undefined,
        service_code: serviceCode.trim() || undefined,
        target_region: targetRegion,
        surcharge_amount: pct,
        combination_mode: combinationMode,
        effective_from: effectiveFrom || undefined,
        effective_to: effectiveTo || undefined,
        confirmation_channel: channel,
        confirmation_ref: confirmationRef.trim(),
        evidence_notes: evidenceNotes.trim() || undefined,
      });
      setConfirmationRef('');
      setEvidenceNotes('');
      setFeedback({ ok: true, text: res.message });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Không thể tạo quy tắc PPXD.',
      });
    }
  };

  const runAction = async (
    action: 'approve' | 'activate' | 'hold',
    id: string,
  ) => {
    try {
      const mut =
        action === 'approve' ? approveMutation : action === 'activate' ? activateMutation : holdMutation;
      const res = await mut.mutateAsync(id);
      setFeedback({ ok: true, text: res.message });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Thao tác thất bại.',
      });
    }
  };

  return (
    <div className="bg-white p-5 rounded-lg border border-slate-200 space-y-5">
      <div>
        <h2 className="text-base font-bold text-slate-800">
          Phụ phí xăng dầu (PPXD) theo đối tác
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Mỗi mức PPXD cần căn cứ (file, email, Zalo). Tạo xong phải duyệt, rồi kích hoạt mới được dùng để tính giá.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-lg text-xs font-semibold border ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Form tạo mới: ít dùng, gập lại để bảng quy tắc lên trước */}
      <details className="group rounded-lg border border-slate-200 bg-slate-50">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
        <Plus aria-hidden className="size-3.5 transition-transform group-open:rotate-45" /> Thêm mức PPXD mới
      </summary>
      <form onSubmit={(e) => void handleCreate(e)} className="space-y-3 border-t border-slate-200 p-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label htmlFor="fuel-partner" className="font-semibold text-slate-700 block mb-1">Đối tác:</label>
            <Select
              id="fuel-partner"
              value={partnerId}
              onChange={(e) => setPartnerId(e.target.value)}
              className="w-full"
            >
              <option value="">— Chọn đối tác —</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="GENERIC">Mọi đối tác</option>
            </Select>
          </div>
          <div>
            <label htmlFor="fuel-region" className="font-semibold text-slate-700 block mb-1">Tuyến phạm vi:</label>
            <Select
              id="fuel-region"
              value={targetRegion}
              onChange={(e) => setTargetRegion(e.target.value)}
              className="w-full"
            >
              <option value="ALL">Tất cả tuyến (theo dịch vụ)</option>
              <option value="USA">Mỹ (USA)</option>
              <option value="AU">Úc (AU)</option>
              <option value="CANADA">Canada</option>
              <option value="UK">Anh (UK)</option>
              <option value="EU">Châu Âu (EU)</option>
              <option value="MULTI_ZONE">Đa vùng (Zone)</option>
            </Select>
          </div>
          <div>
            <label htmlFor="fuel-service" className="font-semibold text-slate-700 block mb-1">Mã dịch vụ (nếu riêng):</label>
            <Input
              id="fuel-service"
              type="text"
              value={serviceCode}
              onChange={(e) => setServiceCode(e.target.value)}
              placeholder="Để trống nếu chung đối tác"
              className="w-full"
            />
          </div>
          <div>
            <label htmlFor="fuel-account" className="font-semibold text-slate-700 block mb-1">Account (nếu có):</label>
            <Input
              id="fuel-account"
              type="text"
              value={accountCode}
              onChange={(e) => setAccountCode(e.target.value)}
              placeholder="VD: ACC-UPS-01"
              className="w-full"
            />
          </div>
          <div>
            <label htmlFor="fuel-pct" className="font-semibold text-slate-700 block mb-1">Tỷ lệ % PPXD:</label>
            <Input
              id="fuel-pct"
              type="text"
              inputMode="decimal"
              placeholder="VD: 18 hoặc 8,5"
              value={ratePercent}
              onChange={(e) => setRatePercent(e.target.value)}
              className="w-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label htmlFor="fuel-eff-from" className="font-semibold text-slate-700 block mb-1">Hiệu lực từ:</label>
            <Input
              id="fuel-eff-from"
              type="date"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              className="w-full"
            />
          </div>
          <div>
            <label htmlFor="fuel-eff-to" className="font-semibold text-slate-700 block mb-1">Hết hạn (tùy chọn):</label>
            <Input
              id="fuel-eff-to"
              type="date"
              value={effectiveTo}
              onChange={(e) => setEffectiveTo(e.target.value)}
              className="w-full"
            />
          </div>
          <div>
            <label htmlFor="fuel-channel" className="font-semibold text-slate-700 block mb-1">Kênh xác nhận:</label>
            <Select
              id="fuel-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as 'FILE' | 'EMAIL' | 'ZALO' | 'NOTICE')}
              className="w-full"
            >
              <option value="ZALO">Zalo đối tác</option>
              <option value="EMAIL">Email thông báo</option>
              <option value="FILE">File bảng giá gốc</option>
              <option value="NOTICE">Công văn / Thông báo</option>
            </Select>
          </div>
          <div>
            <label htmlFor="fuel-mode" className="font-semibold text-slate-700 block mb-1">Quan hệ khi trùng:</label>
            <Select
              id="fuel-mode"
              value={combinationMode}
              onChange={(e) => setCombinationMode(e.target.value as 'UNRESOLVED' | 'OVERRIDE' | 'ADDITIVE' | 'EXCLUSIVE')}
              className="w-full"
            >
              <option value="OVERRIDE">Thay mức cũ</option>
              <option value="ADDITIVE">Cộng thêm vào mức cũ</option>
              <option value="EXCLUSIVE">Dùng riêng, không gộp</option>
              <option value="UNRESOLVED">Chưa rõ, tạm giữ nếu trùng</option>
            </Select>
          </div>
          <Button variant="dark"
            type="submit"
            disabled={createMutation.isPending}
            className="w-full"
          >
            <Plus className="w-3.5 h-3.5" />
            {createMutation.isPending ? 'Đang lưu...' : 'Tạo (chờ duyệt)'}
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="fuel-ref" className="font-semibold text-slate-700 block mb-1">
              Căn cứ xác nhận (bắt buộc):
            </label>
            <Input
              id="fuel-ref"
              type="text"
              value={confirmationRef}
              onChange={(e) => setConfirmationRef(e.target.value)}
              placeholder="VD: Tin nhắn Zalo Ms. Lan ngày 30/11 xác nhận PPXD tháng 12 = 18%"
              className="w-full"
            />
          </div>
          <div>
            <label htmlFor="fuel-notes" className="font-semibold text-slate-700 block mb-1">
              Ghi chú phạm vi / ngoại lệ:
            </label>
            <Input
              id="fuel-notes"
              type="text"
              value={evidenceNotes}
              onChange={(e) => setEvidenceNotes(e.target.value)}
              placeholder="VD: Áp dụng cho UPS Saver, không áp dụng chuyên tuyến"
              className="w-full"
            />
          </div>
        </div>
      </form>
      </details>

      {/* Rules Table */}
      <div className="overflow-x-auto border border-slate-200 rounded-lg">
        <Table.Root size="1" variant="surface">
          <Table.Header className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
            <Table.Row>
              <Table.ColumnHeaderCell scope="col">Phiên bản &amp; Đối tác</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Phạm vi áp dụng</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">% PPXD</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Hiệu lực</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Bằng chứng &amp; Người duyệt</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-center">Trạng thái</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">Thao tác</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body className="divide-y divide-slate-100">
            {isError ? (
              <QueryErrorRow
                colSpan={7}
                message={error instanceof Error ? error.message : undefined}
                onRetry={() => void refetch()}
              />
            ) : isLoading ? (
              <TableSkeletonRows columns={7} rows={4} />
            ) : rules.length === 0 ? (
              <Table.Row>
                <Table.Cell colSpan={7} className="text-center text-slate-500 italic">
                  Chưa có quy tắc PPXD độc lập nào. Hãy tạo quy tắc mới ở khung trên.
                </Table.Cell>
              </Table.Row>
            ) : (
              rules.map((r) => {
                const badge = STATUS_BADGE[r.rule_status] || { label: r.rule_status, cls: 'bg-slate-100 text-slate-700' };
                return (
                  <Table.Row key={r.id} className="hover:bg-slate-50">
                    <Table.Cell className="whitespace-nowrap">
                      <div className="font-bold text-slate-900">
                        v{r.version} · {r.partner_id}
                      </div>
                      <div className="text-[11px] text-slate-500">{r.combination_mode}</div>
                    </Table.Cell>
                    <Table.Cell>
                      <div className="font-semibold text-slate-800">
                        {r.target_region === 'ALL' ? 'Mọi tuyến' : formatRegionName(r.target_region)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {r.service_code ? `Dịch vụ: ${r.service_code}` : 'Theo phạm vi đối tác'}
                        {r.account_code ? ` · Acc: ${r.account_code}` : ''}
                      </div>
                    </Table.Cell>
                    <Table.Cell className="text-right font-bold text-blue-700 tabular-nums whitespace-nowrap">
                      +{formatPercent(r.surcharge_amount)}
                    </Table.Cell>
                    <Table.Cell className="text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                      {r.effective_from || '—'} → {r.effective_to || 'Chưa đặt'}
                    </Table.Cell>
                    <Table.Cell className="max-w-xs">
                      <div className="font-medium text-slate-800 truncate" title={r.confirmation_ref || ''}>
                        [{r.confirmation_channel || 'N/A'}] {r.confirmation_ref}
                      </div>
                      {r.verified_by && (
                        <div className="text-[11px] text-slate-500">
                          Duyệt: {r.verified_by} {r.activated_by ? `· Kích hoạt: ${r.activated_by}` : ''}
                        </div>
                      )}
                    </Table.Cell>
                    <Table.Cell className="text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="text-right whitespace-nowrap space-x-1">
                      {(r.rule_status === 'PENDING_REVIEW' || r.rule_status === 'HOLD') && (
                        <Button variant="secondary" size="1"
                          type="button"
                          onClick={() => void runAction('approve', r.id)}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Duyệt
                        </Button>
                      )}
                      {r.rule_status === 'APPROVED' && (
                        <Button variant="success" size="1"
                          type="button"
                          onClick={() => void runAction('activate', r.id)}
                        >
                          <Play className="w-3.5 h-3.5" /> Kích hoạt
                        </Button>
                      )}
                      {['PENDING_REVIEW', 'APPROVED', 'ACTIVE'].includes(r.rule_status) && (
                        <Button variant="softDanger" size="1"
                          type="button"
                          onClick={() => void runAction('hold', r.id)}
                        >
                          <PauseCircle className="w-3.5 h-3.5" /> HOLD
                        </Button>
                      )}
                    </Table.Cell>
                  </Table.Row>
                );
              })
            )}
          </Table.Body>
        </Table.Root>
      </div>
    </div>
  );
}
