import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { TypedAnswerForms } from '@/components/features/assistant/TypedAnswerForms';
import type { ClarificationQuestionItem } from '@/types/pricing';

afterEach(cleanup);

const question = { id: 'q1', question_key: 'BATCH_FOREIGN_CURRENCY', status: 'OPEN', category: 'FX', target_cell_or_ref: 'USD,JPY' } as unknown as ClarificationQuestionItem;

function setup() {
  const onSend = vi.fn(async () => true);
  const onError = vi.fn();
  render(<Theme><TypedAnswerForms question={question} busy={false} onSend={onSend} onError={onError} /></Theme>);
  return { onSend, onError };
}

describe('câu hỏi tỷ giá', () => {
  it('F96: "165,5" là 165,5 đ (không thành 1655); "25.450" là 25450', async () => {
    const { onSend } = setup();
    fireEvent.change(screen.getByLabelText('1 USD = ? đ'), { target: { value: '25.450' } });
    fireEvent.change(screen.getByLabelText('1 JPY = ? đ'), { target: { value: '165,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tỷ giá' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend).toHaveBeenCalledWith({ rates: { USD: 25450, JPY: 165.5 } }, expect.any(String));
  });

  it('F96: một ô gõ sai thì báo, không lặng lẽ bỏ ô đó rồi lưu ô kia', async () => {
    const { onSend, onError } = setup();
    fireEvent.change(screen.getByLabelText('1 USD = ? đ'), { target: { value: '25.450' } });
    fireEvent.change(screen.getByLabelText('1 JPY = ? đ'), { target: { value: '165đ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tỷ giá' }));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0][0]).toContain('JPY');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('F311: loại tiền vừa có tỷ giá chung (bảng khác nhập) rời khỏi câu hỏi thì số đã gõ cho nó không được gửi', async () => {
    const onSend = vi.fn(async () => true);
    const two = { ...question, target_cell_or_ref: 'CHF,SEK' } as ClarificationQuestionItem;
    const view = render(<Theme><TypedAnswerForms question={two} busy={false} onSend={onSend} onError={vi.fn()} /></Theme>);
    fireEvent.change(screen.getByLabelText('1 CHF = ? đ'), { target: { value: '29.000' } });
    fireEvent.change(screen.getByLabelText('1 SEK = ? đ'), { target: { value: '2.400' } });
    view.rerender(<Theme><TypedAnswerForms question={{ ...two, target_cell_or_ref: 'SEK' }} busy={false} onSend={onSend} onError={vi.fn()} /></Theme>);
    expect(screen.queryByLabelText('1 CHF = ? đ')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tỷ giá' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend).toHaveBeenCalledWith({ rates: { SEK: 2400 } }, expect.any(String));
  });
});
