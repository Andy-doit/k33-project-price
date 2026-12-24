import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { TypedAnswerForms } from '@/components/features/assistant/TypedAnswerForms';
import type { ClarificationQuestionItem } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(cleanup);

async function pick(label: string, option: string) {
  fireEvent.keyDown(await screen.findByRole('combobox', { name: label, hidden: true }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: option }), { key: 'Enter' });
}

const question = { id: 'q1', question_key: 'SUR:TEST', status: 'OPEN', category: 'SURCHARGE_AMOUNT' } as unknown as ClarificationQuestionItem;

async function fill(value: string, currency: string) {
  const onSend = vi.fn(async (_payload: Record<string, unknown>, _done: string) => true);
  const onError = vi.fn();
  render(<Theme><TypedAnswerForms question={question} busy={false} onSend={onSend} onError={onError} /></Theme>);
  fireEvent.change(screen.getByLabelText('Mức phí'), { target: { value } });
  await pick('Loại tiền', currency);
  await pick('Đơn vị tính', 'mỗi lô');
  fireEvent.click(screen.getByRole('button', { name: 'Ghi mức phí' }));
  return { onSend, onError };
}

describe('câu hỏi mức phí gõ tay', () => {
  it('ngoại tệ "4.500" không rõ là 4500 hay 4,5: hỏi lại, không ghi', async () => {
    const { onSend, onError } = await fill('4.500', 'USD');
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0][0]).toMatch(/4500/);
    expect(onError.mock.calls[0][0]).toMatch(/4,5/);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('ngoại tệ "4,5" ghi 4,5; tiền đồng "200.000" ghi 200000; câu báo ghi số đã hiểu', async () => {
    const usd = await fill('4,5', 'USD');
    await waitFor(() => expect(usd.onSend).toHaveBeenCalledTimes(1));
    expect(usd.onSend.mock.calls[0][0]).toMatchObject({ surcharge_amount: 4.5, currency: 'USD' });
    expect(usd.onSend.mock.calls[0][1]).toContain('4,5 USD');
    cleanup();
    const vnd = await fill('200.000', 'VND');
    await waitFor(() => expect(vnd.onSend).toHaveBeenCalledTimes(1));
    expect(vnd.onSend.mock.calls[0][0]).toMatchObject({ surcharge_amount: 200000, currency: 'VND' });
  });
});
