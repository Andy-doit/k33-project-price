'use client';

import React, { useState } from 'react';
import { Table } from '@radix-ui/themes';
import { Button, Input } from '@/components/ui';
import { AUDIT_LIMIT, useAuditLog } from '@/hooks/useAdmin';
import { formatDateTime, formatPlainDate } from '@/lib/datetime';
import { formatPercent } from '@/lib/money';

const ROLE_NAMES: Record<string, string> = { ADMIN: 'Quản trị', OPS: 'Vận hành (Ops)', SALES: 'Kinh doanh (Sales)', CUSTOMER: 'Khách hàng' };
const DETAIL_LABELS: Record<string, string> = {
  role: 'vai trò', can_see_cost: 'xem giá vốn', customer_id: 'thuộc khách', display_name: 'tên hiển thị',
  markup_percent: 'mức lời', partner_name: 'đại lý', effective_from: 'hiệu lực từ', superseded_batches_count: 'số bảng cũ được thay',
  batch_id: 'mã bảng',
};

/** Chi tiết nhật ký bằng chữ thường dùng ("khóa", "vai trò: Kinh doanh (Sales)"), không hiện tên trường nội bộ */
export function auditDetailText(detail: Record<string, unknown>, names: Record<string, string> = {}): string {
  return Object.entries(detail)
    .map(([k, v]) => {
      if (k === 'active') return v === false ? 'khóa tài khoản' : v === true ? 'mở khóa' : '';
      const label = DETAIL_LABELS[k] ?? k;
      if (k === 'role' && typeof v === 'string') return `${label}: ${ROLE_NAMES[v] ?? v}`;
      if (k === 'markup_percent' && typeof v === 'number') return `${label}: ${formatPercent(v)}`;
      if (k === 'effective_from' && typeof v === 'string') return `${label}: ${formatPlainDate(v)}`;
      if (typeof v === 'boolean') return `${label}: ${v ? 'có' : 'không'}`;
      if (v === null || v === undefined || v === '') return k === 'customer_id' ? '' : `${label}: không`;
      if (typeof v === 'string' && names[v]) return `${label}: ${names[v].replace(/^khách /, '')}`;
      return `${label}: ${String(v)}`;
    })
    .filter(Boolean)
    .join(', ');
}

/** Cột Đối tượng: thay mã máy (UUID) bằng tên máy chủ gửi kèm, mã gốc vẫn xem được khi rê chuột (R123) */
export function auditTargetText(target: string | null, names: Record<string, string> = {}): string {
  if (!target) return '—';
  return target.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (id) => names[id] ?? id);
}

/** Nhật ký thao tác: 200 dòng gần nhất, lọc theo tên đăng nhập. Không có nội dung gửi lên (mật khẩu, giá). */
export function AuditScreen() {
  const [filter, setFilter] = useState('');
  const [username, setUsername] = useState('');
  const { data: rows = [], isPending, isError } = useAuditLog(username);

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex items-end gap-2 text-xs"
        onSubmit={(e) => {
          e.preventDefault();
          setUsername(filter.trim().toLowerCase());
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="audit-user" className="font-semibold text-slate-700">
            Lọc theo tên đăng nhập
          </label>
          <Input id="audit-user" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Để trống: mọi người" />
        </div>
        <Button variant="secondary" type="submit">
          Lọc
        </Button>
      </form>
      {rows.length >= AUDIT_LIMIT && (
        <p className="text-xs text-slate-600">
          Đang hiện {AUDIT_LIMIT} thao tác gần nhất{username ? ` của ${username}` : ''}; thao tác cũ hơn chưa xem được ở màn này.
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <Table.Root size="1">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell scope="col">Lúc</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Người</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Việc</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Đối tượng</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Kết quả</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {(isPending || isError || rows.length === 0) && (
              <Table.Row>
                <Table.Cell colSpan={5} className={`text-center ${isError ? 'text-rose-700' : 'text-slate-500'}`}>
                  {isPending ? <span role="status">Đang tải…</span> : isError ? 'Không tải được nhật ký.' : 'Chưa có thao tác nào.'}
                </Table.Cell>
              </Table.Row>
            )}
            {rows.map((r) => {
              const failed = r.status !== null && r.status >= 400;
              return (
                <Table.Row key={r.id}>
                  <Table.Cell className="whitespace-nowrap text-xs tabular-nums text-slate-600">{formatDateTime(r.at)}</Table.Cell>
                  <Table.Cell className="font-mono text-xs">{r.username}</Table.Cell>
                  <Table.Cell className="text-xs">
                    {r.action}
                    {r.detail && <span className="ml-1 text-slate-500">{auditDetailText(r.detail, r.names)}</span>}
                  </Table.Cell>
                  <Table.Cell className="max-w-xs truncate font-mono text-[11px] text-slate-500" title={r.target ?? undefined}>
                    {auditTargetText(r.target, r.names)}
                  </Table.Cell>
                  <Table.Cell className={`text-xs font-semibold ${failed ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {r.status === null ? '—' : failed ? `Lỗi ${r.status}` : 'Xong'}
                  </Table.Cell>
                </Table.Row>
              );
            })}
          </Table.Body>
        </Table.Root>
      </div>
    </div>
  );
}
