'use client';

import React, { useState } from 'react';
import { Button, Input, Modal, ModalTitle } from '@/components/ui';
import { useChangeOwnPassword } from '@/hooks/useAdmin';
import type { ToastNotice } from '@/types/pricing';
import { Field } from './UsersScreen';

const MIN_PASSWORD = 10;

/** Tự đổi mật khẩu; các máy khác đang đăng nhập bằng tài khoản này bị đăng xuất. */
export function ChangePasswordDialog({ onClose, onNotify }: { onClose: () => void; onNotify: (n: ToastNotice) => void }) {
  const change = useChangeOwnPassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const mismatch = again.length > 0 && again !== next;
  const ready = current.length > 0 && next.length >= MIN_PASSWORD && again === next;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    change.mutate(
      { current_password: current, new_password: next },
      {
        onSuccess: () => {
          onNotify({ type: 'success', message: 'Đã đổi mật khẩu. Các máy khác đang đăng nhập đã bị đăng xuất.' });
          onClose();
        },
      },
    );
  };

  return (
    <Modal onClose={onClose} closeOnOutside={false} className="w-[min(26rem,calc(100vw-2rem))]">
      <ModalTitle className="text-base font-bold">Đổi mật khẩu</ModalTitle>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3 text-xs">
        <Field id="pw-current" label="Mật khẩu hiện tại">
          <Input id="pw-current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field id="pw-next" label="Mật khẩu mới" hint={`Ít nhất ${MIN_PASSWORD} ký tự.`}>
          <Input id="pw-next" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field id="pw-again" label="Nhập lại mật khẩu mới" error={mismatch ? 'Hai lần nhập chưa giống nhau.' : undefined}>
          <Input id="pw-again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
        </Field>
        {change.isError && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
            {change.error instanceof Error ? change.error.message : 'Không đổi được mật khẩu.'}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            Hủy
          </Button>
          <Button variant="primary" type="submit" disabled={!ready || change.isPending}>
            {change.isPending ? 'Đang lưu…' : 'Đổi mật khẩu'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
