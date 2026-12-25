import React, { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { Modal, ModalTitle } from '@/components/ui';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(cleanup);

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <Theme>
      <button type="button" onClick={() => setOpen(true)}>Mở hộp</button>
      {open && (
        <Modal onClose={() => setOpen(false)}>
          <ModalTitle>Hộp thử</ModalTitle>
          <button type="button" onClick={() => setOpen(false)}>Đóng</button>
        </Modal>
      )}
    </Theme>
  );
}

describe('hộp thoại', () => {
  it('đóng xong thì tiêu điểm quay về nút đã mở hộp', async () => {
    render(<Page />);
    const opener = screen.getByRole('button', { name: 'Mở hộp' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole('button', { name: 'Đóng' }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('hộp thoại có tên đọc được (trình đọc màn hình nói tiêu đề khi mở)', async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'Mở hộp' }));
    expect(await screen.findByRole('dialog', { name: 'Hộp thử' })).toBeTruthy();
  });
});

/** Hộp tự mở khi vào trang (vd. phiếu vừa tạo mở sẵn ở Lịch sử báo giá): không có nút nào mở nó. */
function AutoOpened({ withFallback }: { withFallback: boolean }) {
  const [open, setOpen] = useState(true);
  return (
    <Theme>
      <button type="button" data-row="QT-TEST">Xem phiếu QT-TEST</button>
      {open && (
        <Modal
          onClose={() => setOpen(false)}
          returnFocus={withFallback ? () => document.querySelector<HTMLElement>('button[data-row="QT-TEST"]') : undefined}
        >
          <ModalTitle>Phiếu TEST</ModalTitle>
          <button type="button" onClick={() => setOpen(false)}>Đóng phiếu</button>
        </Modal>
      )}
    </Theme>
  );
}

describe('hộp thoại tự mở (FOCUS-4: nút mở đã không còn)', () => {
  it('đóng xong thì tiêu điểm về chỗ dự phòng, không rơi về body', async () => {
    render(<AutoOpened withFallback />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đóng phiếu' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Xem phiếu QT-TEST' })));
  });

  it('không khai chỗ dự phòng thì như cũ (không tự chọn phần tử nào)', async () => {
    render(<AutoOpened withFallback={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đóng phiếu' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
  });
});

// Đặt id riêng cho tiêu đề làm hộp thoại mất tên (Radix nối aria-labelledby bằng id tự sinh): không cho phép
// @ts-expect-error ModalTitle không nhận id
export const titleWithId = <ModalTitle id="x">x</ModalTitle>;
