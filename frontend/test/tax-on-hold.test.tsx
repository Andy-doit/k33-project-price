import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { approvalTodo, blockerInChat } from '@/lib/assistant';
import type { ApprovalBlocker } from '@/types/pricing';

const held = { code: 'TAX_ON_HOLD', count: 1, message: 'Sheet AIR C còn chờ đại lý trả lời PPXD. Khi đại lý trả lời, sửa câu đó rồi mới duyệt được.' } as ApprovalBlocker;

describe('chưa rõ PPXD/VAT thì không duyệt được', () => {
  it('lý do chặn hiện ngay trong trợ lý, đúng câu máy chủ gửi', () => {
    expect(blockerInChat(held, false)).toBe(true);
    expect(approvalTodo([held], false).map((t) => t.text)).toEqual([held.message]);
  });

  it('khung "Cần hỏi đại lý" nói rõ chưa duyệt được, không nói "chỉ sửa được trước khi duyệt"', async () => {
    const { SupplierQuestionsCard } = await import('@/components/features/assistant/SupplierQuestionsCard');
    render(<SupplierQuestionsCard list={[{ id: 'f', sheet: 'AIR C', text: 'PPXD?', lateEditable: false, tax: true }]} partnerName="NCC thử" filename="thu.xlsx" onNotify={() => undefined} />);
    expect(screen.getByText(/chưa duyệt được/)).toBeTruthy();
    expect(screen.queryByText(/chỉ sửa được trước khi duyệt/)).toBeNull();
  });
});
