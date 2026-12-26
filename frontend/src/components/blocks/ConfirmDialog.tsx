'use client';

import React from 'react';
import { AlertDialog, Flex } from '@radix-ui/themes';
import { Button } from '@/components/ui';

interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Hành động khó hoàn tác (xóa, đọc lại file): nút xác nhận màu đỏ */
  danger?: boolean;
}

type ConfirmFn = (message: string, options?: ConfirmOptions) => Promise<boolean>;

/** Không có provider (test, trang lẻ) thì dùng hộp thoại của trình duyệt */
const ConfirmContext = React.createContext<ConfirmFn>((message) => Promise.resolve(window.confirm(message)));

/** Hỏi xác nhận bằng hộp thoại cùng kiểu giao diện; trả về true khi người dùng đồng ý. */
export function useConfirm(): ConfirmFn {
  return React.useContext(ConfirmContext);
}

interface Pending extends ConfirmOptions {
  message: string;
  resolve: (ok: boolean) => void;
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = React.useState<Pending | null>(null);
  // Chữ của lần hỏi gần nhất: lúc hộp đang đóng (hiệu ứng mờ) pending đã null, vẫn hiện đúng chữ vừa bấm, không nháy về "Đồng ý"
  const [shown, setShown] = React.useState<ConfirmOptions & { message: string }>({ message: '' });
  // Nút đã mở hộp: đóng hộp thì trả focus về đó (người dùng bàn phím không bị mất chỗ)
  const opener = React.useRef<HTMLElement | null>(null);

  const confirm = React.useCallback<ConfirmFn>(
    (message, options) =>
      new Promise<boolean>((resolve) => {
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setPending({ message, resolve, ...options });
        setShown({ message, ...options });
      }),
    [],
  );

  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog.Root open={pending !== null} onOpenChange={(open) => !open && close(false)}>
        <AlertDialog.Content
          maxWidth="440px"
          onCloseAutoFocus={(event) => {
            if (opener.current?.isConnected) {
              event.preventDefault();
              opener.current.focus();
            }
            opener.current = null;
          }}
        >
          <AlertDialog.Title size="3">{shown.title ?? 'Xác nhận'}</AlertDialog.Title>
          <AlertDialog.Description size="2" className="whitespace-pre-line text-slate-700">
            {shown.message}
          </AlertDialog.Description>
          <Flex gap="2" mt="4" justify="end">
            <AlertDialog.Cancel>
              <Button variant="secondary" type="button">
                {shown.cancelLabel ?? 'Hủy'}
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action>
              <Button variant={shown.danger ? 'danger' : 'primary'} type="button" onClick={() => close(true)}>
                {shown.confirmLabel ?? 'Đồng ý'}
              </Button>
            </AlertDialog.Action>
          </Flex>
        </AlertDialog.Content>
      </AlertDialog.Root>
    </ConfirmContext.Provider>
  );
}
