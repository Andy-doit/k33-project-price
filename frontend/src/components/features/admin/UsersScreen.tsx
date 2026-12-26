'use client';

import React, { useState } from 'react';
import { Table } from '@radix-ui/themes';
import { KeyRound, Lock, Unlock, UserPlus } from 'lucide-react';
import { Button, Checkbox, Input, Modal, ModalTitle, Select } from '@/components/ui';
import { useCreateUser, useResetPassword, useUpdateUser, useUsers, type ManagedUser } from '@/hooks/useAdmin';
import { useMe, type Role } from '@/hooks/useAuth';
import { useCustomers } from '@/hooks/useCustomers';
import { formatDateTime } from '@/lib/datetime';
import type { ToastNotice } from '@/types/pricing';

const ROLE_OPTIONS: Array<{ value: Role; label: string }> = [
  { value: 'ADMIN', label: 'Quản trị' },
  { value: 'OPS', label: 'Vận hành (Ops)' },
  { value: 'SALES', label: 'Kinh doanh (Sales)' },
  { value: 'CUSTOMER', label: 'Khách hàng' },
];
const MIN_PASSWORD = 10;

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Lỗi không xác định');

/** Quản trị: tạo tài khoản, đổi vai trò, cho Sales xem giá vốn, khóa, đặt lại mật khẩu. */
export function UsersScreen({ onNotify }: { onNotify: (n: ToastNotice) => void }) {
  const { data: users = [], isPending, isError, refetch } = useUsers();
  const me = useMe().data;
  const update = useUpdateUser();
  const [creating, setCreating] = useState(false);
  const [resetFor, setResetFor] = useState<ManagedUser | null>(null);

  const change = (user: ManagedUser, patch: { role?: Role; can_see_cost?: boolean; active?: boolean }, done: string) =>
    update.mutate(
      { id: user.id, ...patch },
      {
        onSuccess: () => onNotify({ type: 'success', message: done }),
        onError: (err) => onNotify({ type: 'error', message: errorText(err) }),
      },
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-xs text-slate-600">
          Sales mặc định không thấy giá mua, giá vốn và tên nhà cung cấp; bật &quot;Xem giá vốn&quot; cho riêng người cần. Đổi vai trò hoặc khóa thì người đó bị
          đăng xuất ngay.
        </p>
        <Button variant="dark" type="button" onClick={() => setCreating(true)}>
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Thêm tài khoản
        </Button>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <Table.Root size="1">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell scope="col">Tài khoản</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Vai trò</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Xem giá vốn</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col">Lần dùng gần nhất</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell scope="col" className="text-right">
                Thao tác
              </Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {isPending && (
              <Table.Row>
                <Table.Cell colSpan={5} className="text-center text-slate-500">
                  <span role="status">Đang tải…</span>
                </Table.Cell>
              </Table.Row>
            )}
            {isError && (
              <Table.Row>
                <Table.Cell colSpan={5} className="text-center text-rose-700" role="alert">
                  Không tải được danh sách.{' '}
                  <Button variant="link" type="button" onClick={() => void refetch()}>
                    Thử lại
                  </Button>
                </Table.Cell>
              </Table.Row>
            )}
            {users.map((u) => {
              const self = u.id === me?.id;
              return (
                <Table.Row key={u.id} className={u.active ? '' : 'bg-slate-50 text-slate-500'}>
                  <Table.Cell>
                    <div className="font-semibold text-slate-800">
                      {u.display_name}
                      {self && <span className="ml-1 text-[11px] font-normal text-slate-500">(bạn)</span>}
                      {!u.active && <span className="ml-1 rounded bg-slate-200 px-1.5 text-[11px] font-bold text-slate-600">Đã khóa</span>}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{u.username}</div>
                  </Table.Cell>
                  <Table.Cell>
                    <Select
                      aria-label={`Vai trò của ${u.display_name}`}
                      value={u.role}
                      disabled={update.isPending}
                      onChange={(e) => change(u, { role: e.target.value as Role }, `Đã đổi vai trò của ${u.display_name}.`)}
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                    {u.role === 'CUSTOMER' && <div className="mt-1 text-[11px] text-slate-600">Khách: {u.customer_name ?? 'chưa gắn khách'}</div>}
                  </Table.Cell>
                  <Table.Cell>
                    {u.role === 'SALES' ? (
                      <label className="inline-flex items-center gap-2 text-xs">
                        <Checkbox
                          checked={u.can_see_cost}
                          disabled={update.isPending}
                          aria-label={`Cho ${u.display_name} xem giá vốn`}
                          onChange={(e) =>
                            change(u, { can_see_cost: e.target.checked }, e.target.checked ? `${u.display_name} đã xem được giá vốn.` : `${u.display_name} không còn xem giá vốn.`)
                          }
                        />
                        {u.can_see_cost ? 'Được xem' : 'Ẩn'}
                      </label>
                    ) : (
                      <span className="text-xs text-slate-500">{u.role === 'CUSTOMER' ? 'Không' : 'Luôn thấy'}</span>
                    )}
                  </Table.Cell>
                  <Table.Cell className="text-xs tabular-nums text-slate-600">{u.last_seen_at ? formatDateTime(u.last_seen_at) : 'Đã đăng xuất hoặc chưa đăng nhập'}</Table.Cell>
                  <Table.Cell className="text-right">
                    <div className="inline-flex gap-2">
                      <Button variant="secondary" size="1" type="button" onClick={() => setResetFor(u)}>
                        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                        Đặt lại mật khẩu
                      </Button>
                      {!self && (
                        <Button
                          variant={u.active ? 'softDanger' : 'secondary'}
                          size="1"
                          type="button"
                          disabled={update.isPending}
                          onClick={() => change(u, { active: !u.active }, u.active ? `Đã khóa ${u.display_name}.` : `Đã mở khóa ${u.display_name}.`)}
                        >
                          {u.active ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : <Unlock className="h-3.5 w-3.5" aria-hidden="true" />}
                          {u.active ? 'Khóa' : 'Mở khóa'}
                        </Button>
                      )}
                    </div>
                  </Table.Cell>
                </Table.Row>
              );
            })}
          </Table.Body>
        </Table.Root>
      </div>

      {creating && <CreateUserDialog onClose={() => setCreating(false)} onNotify={onNotify} />}
      {resetFor && <ResetPasswordDialog user={resetFor} onClose={() => setResetFor(null)} onNotify={onNotify} />}
    </div>
  );
}

function CreateUserDialog({ onClose, onNotify }: { onClose: () => void; onNotify: (n: ToastNotice) => void }) {
  const create = useCreateUser();
  const [form, setForm] = useState({ username: '', display_name: '', password: '', role: 'SALES' as Role, can_see_cost: false, customer_id: '' });
  const { data: customers = [] } = useCustomers();
  const needsCustomer = form.role === 'CUSTOMER' && !form.customer_id;
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const tooShort = form.password.length > 0 && form.password.length < MIN_PASSWORD;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    create.mutate(
      {
        ...form,
        username: form.username.trim().toLowerCase(),
        can_see_cost: form.role === 'SALES' && form.can_see_cost,
        customer_id: form.role === 'CUSTOMER' ? form.customer_id : undefined,
      },
      {
        onSuccess: (u) => {
          onNotify({ type: 'success', message: `Đã tạo tài khoản ${u.username}. Gửi mật khẩu cho người đó qua kênh riêng.` });
          onClose();
        },
      },
    );
  };

  return (
    <Modal onClose={onClose} closeOnOutside={false} className="w-[min(28rem,calc(100vw-2rem))]">
      <ModalTitle className="text-base font-bold">Thêm tài khoản</ModalTitle>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3 text-xs">
        <Field id="new-username" label="Tên đăng nhập" hint="Chữ thường không dấu, số, dấu chấm, gạch dưới.">
          <Input id="new-username" autoComplete="off" required value={form.username} onChange={(e) => set('username', e.target.value)} />
        </Field>
        <Field id="new-name" label="Tên hiển thị">
          <Input id="new-name" value={form.display_name} onChange={(e) => set('display_name', e.target.value)} />
        </Field>
        <Field id="new-password" label="Mật khẩu" hint={`Ít nhất ${MIN_PASSWORD} ký tự.`} error={tooShort ? `Còn thiếu ${MIN_PASSWORD - form.password.length} ký tự.` : undefined}>
          <Input id="new-password" type="password" autoComplete="new-password" required value={form.password} onChange={(e) => set('password', e.target.value)} />
        </Field>
        <Field id="new-role" label="Vai trò">
          <Select id="new-role" value={form.role} onChange={(e) => set('role', e.target.value as Role)}>
            {ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        </Field>
        {form.role === 'CUSTOMER' && (
          <Field
            id="new-customer"
            label="Thuộc khách"
            hint={customers.length ? 'Người này chỉ thấy yêu cầu và báo giá của khách này.' : 'Chưa có khách nào. Tạo khách ở mục "Khách hàng" trước rồi quay lại đây.'}
          >
            <Select id="new-customer" value={form.customer_id} onChange={(e) => set('customer_id', e.target.value)}>
              <option value="">Chọn khách…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.code}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {form.role === 'SALES' && (
          <label className="inline-flex items-center gap-2">
            <Checkbox checked={form.can_see_cost} onChange={(e) => set('can_see_cost', e.target.checked)} />
            Cho xem giá vốn và tên nhà cung cấp
          </label>
        )}
        {create.isError && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
            {errorText(create.error)}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={create.isPending || !form.username.trim() || form.password.length < MIN_PASSWORD || needsCustomer}>
            {create.isPending ? 'Đang tạo…' : 'Tạo tài khoản'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ResetPasswordDialog({ user, onClose, onNotify }: { user: ManagedUser; onClose: () => void; onNotify: (n: ToastNotice) => void }) {
  const reset = useResetPassword();
  const [password, setPassword] = useState('');
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    reset.mutate(
      { id: user.id, password },
      {
        onSuccess: () => {
          onNotify({ type: 'success', message: `Đã đặt lại mật khẩu cho ${user.display_name}. Người đó đã bị đăng xuất khỏi mọi máy.` });
          onClose();
        },
      },
    );
  };
  return (
    <Modal onClose={onClose} closeOnOutside={false} className="w-[min(26rem,calc(100vw-2rem))]">
      <ModalTitle className="text-base font-bold">Đặt lại mật khẩu: {user.display_name}</ModalTitle>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3 text-xs">
        <Field id="reset-password" label="Mật khẩu mới" hint={`Ít nhất ${MIN_PASSWORD} ký tự. Gửi cho người đó qua kênh riêng.`}>
          <Input id="reset-password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {reset.isError && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
            {errorText(reset.error)}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={reset.isPending || password.length < MIN_PASSWORD}>
            {reset.isPending ? 'Đang lưu…' : 'Đặt lại'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Id của dòng gợi ý/lỗi dưới ô; ô nằm lồng bên trong (vd. chọn file) thì tự gắn id này. */
export const fieldMessageId = (id: string) => `${id}-msg`;

export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  const msgId = fieldMessageId(id);
  // Ô trực tiếp (cùng id với nhãn): gắn dòng gợi ý/lỗi để trình đọc màn hình đọc kèm, báo ô đang lỗi
  const field =
    React.isValidElement<{ id?: string }>(children) && children.props.id === id && (error || hint)
      ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
          'aria-describedby': msgId,
          ...(error ? { 'aria-invalid': true } : {}),
        })
      : children;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold text-slate-700">
        {label}
      </label>
      {field}
      {error ? (
        <p id={msgId} className="text-[11px] text-rose-700">
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="text-[11px] text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
