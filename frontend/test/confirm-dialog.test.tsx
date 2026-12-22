import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { ConfirmProvider, useConfirm } from '@/components/blocks/ConfirmDialog';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(cleanup);

function Asker({ onAnswer }: { onAnswer: (ok: boolean) => void }) {
  const confirm = useConfirm();
  return (
    <button type="button" onClick={async () => onAnswer(await confirm('Xóa hẳn bản này?', { confirmLabel: 'Xóa', danger: true }))}>
      Hỏi
    </button>
  );
}

const setup = () => {
  const answers: boolean[] = [];
  render(
    <Theme>
      <ConfirmProvider>
        <Asker onAnswer={(ok) => answers.push(ok)} />
      </ConfirmProvider>
    </Theme>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Hỏi' }));
  return answers;
};

describe('hộp xác nhận chung', () => {
  it('bấm nút xác nhận thì trả về true và đóng hộp', async () => {
    const answers = setup();
    expect(await screen.findByText('Xóa hẳn bản này?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa' }));
    await waitFor(() => expect(answers).toEqual([true]));
    await waitFor(() => expect(screen.queryByText('Xóa hẳn bản này?')).toBeNull());
  });

  it('bấm Hủy thì trả về false', async () => {
    const answers = setup();
    await screen.findByText('Xóa hẳn bản này?');
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(answers).toEqual([false]));
  });
});
