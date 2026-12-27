'use client';

import React, { useMemo, useState } from 'react';
import { Table } from '@radix-ui/themes';
import { History, Lock, Pencil, Search, Unlock, UserPlus } from 'lucide-react';
import { Button, Checkbox, Input, Modal, ModalTitle, Select } from '@/components/ui';
import { useCreateCustomer, useCustomers, useUpdateCustomer, type Customer, type CustomerFields } from '@/hooks/useCustomers';
import { useUsers } from '@/hooks/useAdmin';
import { useMe } from '@/hooks/useAuth';
import type { ToastNotice } from '@/types/pricing';
import { Field } from './admin/UsersScreen';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Lỗi không xác định');
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

/**
 * Danh sách khách. Sales thấy và thêm khách của mình; Quản trị giao khách cho Sales và khóa khách.
 */
export function CustomersScreen({ onNotify, onOpenQuotes }: { onNotify: (n: ToastNotice) => void; onOpenQuotes?: (customerId: string) => void }) {
  const me = useMe().data;
  const isAdmin = me?.role === 'ADMIN';
  const [showLocked, setShowLocked] = useState(false);
  const { data: customers = [], isPending, isError, refetch } = useCustomers(showLocked);
  const update = useUpdateCustomer();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  // Chỉ Quản trị xem được danh sách tài khoản để giao khách
  const { data: users = [], isSuccess: usersLoaded } = useUsers(isAdmin);
  const salesUsers = users.filter((u) => u.role === 'SALES' && u.active);
  // Người phụ trách không còn trong danh sách Sales: chỉ nói lý do khi đã tải xong danh sách tài khoản
  const formerSalesLabel = (id: string, name: string | null | undefined) => {
    const shown = name ?? 'Tài khoản cũ';
    if (!usersLoaded) return shown;
    const u = users.find((x) => x.id === id);
    return u && u.active ? `${shown} (không còn là Sales, nên giao lại)` : `${shown} (đã khóa, nên giao lại)`;
  };

  const shown = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return customers;
    return customers.filter((c) => [c.code, c.name, c.contact_name, c.phone, c.email].some((v) => v && fold(v).includes(q)));
  }, [customers, query]);

  const patch = (c: Customer, change: CustomerFields, done: string) =>
    update.mutate(
      { id: c.id, ...change },
      { onSuccess: () => onNotify({ type: 'success', message: done }), onError: (err) => onNotify({ type: 'error', message: errorText(err) }) },
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-xs text-slate-600">
          {me?.role === 'SALES'
            ? 'Khách bạn phụ trách. Khách bạn thêm sẽ thuộc về bạn. Chọn khách khi so sánh giá để áp đúng mức lời và lưu phiếu theo khách.'
            : 'Mỗi khách có một Sales phụ trách; Sales chỉ thấy và báo giá cho khách của mình. Khách chưa giao ai thì chỉ Quản trị và Ops thấy.'}
        </p>
        <Button variant="dark" type="button" onClick={() => setEditing('new')}>
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Thêm khách
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <Input aria-label="Tìm khách hàng" placeholder="Tìm theo mã, tên, số điện thoại…" className="w-72 pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {isAdmin && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-600">
            <Checkbox checked={showLocked} onChange={(e) => setShowLocked(e.target.checked)} />
            Hiện cả khách đã khóa
          </label>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <Table.Root size="1">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell scope="col">Khách hàng</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Liên hệ</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Sales phụ trách</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">
                Thao tác
              </Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {(isPending || isError || shown.length === 0) && (
              <Table.Row>
                <Table.Cell colSpan={4} className={`text-center ${isError ? 'text-rose-700' : 'text-slate-500'}`}>
                  {isPending ? (
                    <span role="status">Đang tải…</span>
                  ) : isError ? (
                    <span role="alert">
                      Không tải được danh sách.{' '}
                      <Button variant="link" type="button" onClick={() => void refetch()}>
                        Thử lại
                      </Button>
                    </span>
                  ) : customers.length === 0 ? (
                    'Chưa có khách nào. Bấm "Thêm khách" để bắt đầu.'
                  ) : (
                    'Không có khách khớp với ô tìm.'
                  )}
                </Table.Cell>
              </Table.Row>
            )}
            {!isPending &&
              shown.map((c) => (
                <Table.Row key={c.id} className={c.active ? '' : 'bg-slate-50 text-slate-500'}>
                  <Table.Cell>
                    <div className="font-semibold text-slate-800">
                      {c.name}
                      {!c.active && <span className="ml-1 rounded bg-slate-200 px-1.5 text-[11px] font-bold text-slate-600">Đã khóa</span>}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{c.code}</div>
                  </Table.Cell>
                  <Table.Cell className="text-xs text-slate-600">
                    {[c.contact_name, c.phone, c.email].filter(Boolean).join(' · ') || '—'}
                  </Table.Cell>
                  <Table.Cell className="text-xs">
                    {isAdmin ? (
                      <Select
                        aria-label={`Sales phụ trách ${c.name}`}
                        value={c.sales_user_id ?? ''}
                        disabled={update.isPending}
                        onChange={(e) => {
                          const next = salesUsers.find((u) => u.id === e.target.value);
                          patch(c, { sales_user_id: e.target.value || null }, next ? `Đã giao ${c.name} cho ${next.display_name}.` : `${c.name} chưa giao cho ai.`);
                        }}
                      >
                        <option value="">Chưa giao</option>
                        {salesUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.display_name}
                          </option>
                        ))}
                        {/* Người phụ trách đã khóa (hoặc không còn là Sales) vẫn hiện để không đổi nhầm, kèm lời nhắc giao lại */}
                        {c.sales_user_id && !salesUsers.some((u) => u.id === c.sales_user_id) && (
                          <option value={c.sales_user_id}>{formerSalesLabel(c.sales_user_id, c.sales_name)}</option>
                        )}
                      </Select>
                    ) : (
                      <span className="text-slate-600">{c.sales_name ?? 'Chưa giao'}</span>
                    )}
                  </Table.Cell>
                  <Table.Cell className="text-right">
                    <div className="inline-flex gap-2">
                      {onOpenQuotes && (
                        <Button variant="secondary" size="1" type="button" onClick={() => onOpenQuotes(c.id)} aria-label={`Xem phiếu báo giá của ${c.name}`}>
                          <History className="h-3.5 w-3.5" aria-hidden="true" />
                          Phiếu
                        </Button>
                      )}
                      <Button variant="secondary" size="1" type="button" onClick={() => setEditing(c)}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Sửa
                      </Button>
                      {isAdmin && (
                        <Button
                          variant={c.active ? 'softDanger' : 'secondary'}
                          size="1"
                          type="button"
                          disabled={update.isPending}
                          onClick={() => patch(c, { active: !c.active }, c.active ? `Đã khóa khách ${c.name}.` : `Đã mở khóa khách ${c.name}.`)}
                        >
                          {c.active ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : <Unlock className="h-3.5 w-3.5" aria-hidden="true" />}
                          {c.active ? 'Khóa' : 'Mở khóa'}
                        </Button>
                      )}
                    </div>
                  </Table.Cell>
                </Table.Row>
              ))}
          </Table.Body>
        </Table.Root>
      </div>

      {editing && (
        <CustomerDialog
          customer={editing === 'new' ? null : editing}
          salesUsers={isAdmin ? salesUsers : null}
          onClose={() => setEditing(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

function CustomerDialog({
  customer,
  salesUsers,
  onClose,
  onNotify,
}: {
  customer: Customer | null;
  /** null = người đang dùng không giao khách được (không phải Quản trị) */
  salesUsers: Array<{ id: string; display_name: string }> | null;
  onClose: () => void;
  onNotify: (n: ToastNotice) => void;
}) {
  const create = useCreateCustomer();
  const update = useUpdateCustomer();
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const [form, setForm] = useState({
    code: '',
    name: customer?.name ?? '',
    contact_name: customer?.contact_name ?? '',
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
    note: customer?.note ?? '',
    sales_user_id: customer?.sales_user_id ?? '',
  });
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const fields = { name: form.name.trim(), contact_name: form.contact_name, phone: form.phone, email: form.email.trim(), note: form.note };
    const done = (c: Customer) => {
      onNotify({ type: 'success', message: customer ? `Đã lưu khách ${c.name}.` : `Đã thêm khách ${c.name} (mã ${c.code}).` });
      onClose();
    };
    if (customer) update.mutate({ id: customer.id, ...fields }, { onSuccess: done });
    else
      create.mutate(
        { ...fields, ...(form.code.trim() ? { code: form.code.trim() } : {}), ...(salesUsers && form.sales_user_id ? { sales_user_id: form.sales_user_id } : {}) },
        { onSuccess: done },
      );
  };

  return (
    <Modal onClose={onClose} closeOnOutside={false} className="w-[min(30rem,calc(100vw-2rem))]">
      <ModalTitle className="text-base font-bold">{customer ? `Sửa khách: ${customer.name}` : 'Thêm khách hàng'}</ModalTitle>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3 text-xs">
        <Field id="cus-name" label="Tên khách">
          <Input id="cus-name" required maxLength={120} value={form.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        {!customer && (
          <Field id="cus-code" label="Mã khách (không bắt buộc)" hint="Để trống thì máy tự đặt (KH0001, KH0002…).">
            <Input id="cus-code" maxLength={20} value={form.code} onChange={(e) => set('code', e.target.value)} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field id="cus-contact" label="Người liên hệ">
            <Input id="cus-contact" maxLength={120} value={form.contact_name} onChange={(e) => set('contact_name', e.target.value)} />
          </Field>
          <Field id="cus-phone" label="Số điện thoại">
            <Input id="cus-phone" inputMode="tel" maxLength={40} value={form.phone} onChange={(e) => set('phone', e.target.value)} />
          </Field>
        </div>
        <Field id="cus-email" label="Email">
          <Input id="cus-email" type="email" maxLength={120} value={form.email} onChange={(e) => set('email', e.target.value)} />
        </Field>
        <Field id="cus-note" label="Ghi chú">
          <Input id="cus-note" maxLength={500} value={form.note} onChange={(e) => set('note', e.target.value)} />
        </Field>
        {!customer && salesUsers && (
          <Field id="cus-sales" label="Sales phụ trách">
            <Select id="cus-sales" value={form.sales_user_id} onChange={(e) => set('sales_user_id', e.target.value)}>
              <option value="">Chưa giao</option>
              {salesUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.display_name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
            {errorText(error)}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={saving || !form.name.trim()}>
            {saving ? 'Đang lưu…' : customer ? 'Lưu' : 'Thêm khách'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
