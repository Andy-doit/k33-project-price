import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { diffChips, loadReviewers, planQuestions, rememberReviewer } from '@/lib/assistant';
import { QuestionCard } from '@/components/features/assistant/QuestionCard';
import { ApproveCard } from '@/components/features/assistant/ApproveCard';
import type { AssistantSummary, ClarificationQuestionItem } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const q = (over: Partial<ClarificationQuestionItem>): ClarificationQuestionItem => ({
  id: over.id ?? 'q',
  batch_id: 'b1',
  question_key: over.question_key ?? `KEY:${over.id ?? 'q'}`,
  category: 'OTHER',
  severity: 'BLOCKER',
  target_sheet: 'Sheet A',
  target_cell_or_ref: null,
  related_rule_id: null,
  question_vi: 'Câu hỏi?',
  context_vi: null,
  suggested_options: [],
  status: 'OPEN',
  answer_raw: null,
  answer_payload: null,
  answered_by: null,
  answered_at: null,
  save_to_skill: true,
  ...over,
});

const wrap = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Theme>{ui}</Theme>
    </QueryClientProvider>,
  );

describe('chia câu hỏi trong hội thoại', () => {
  it('VAT nhiều sheet gộp một khung; một sheet hỏi thẳng; câu không có lựa chọn sang màn chi tiết', () => {
    const plan = planQuestions([
      q({ id: 'v1', category: 'VAT' }),
      q({ id: 'v2', category: 'VAT' }),
      q({ id: 'f1', category: 'FUEL' }),
      q({ id: 'd', category: 'EFFECTIVE_DATE' }),
      q({ id: 'o', suggested_options: [{ value: 'A', label: 'A' }] as never }),
      q({ id: 'x' }),
      q({ id: 'ack', question_key: 'UNREAD_CELLS:1', suggested_options: [{ value: 'A', label: 'A' }] as never }),
      q({ id: 'done', category: 'VAT', status: 'ANSWERED' }),
      q({ id: 'soft', severity: 'RECOMMENDED', suggested_options: [{ value: 'A', label: 'A' }] as never }),
    ]);
    expect(plan.taxGroups.map((g) => [g.category, g.questions.map((x) => x.id)])).toEqual([['VAT', ['v1', 'v2']]]);
    expect(plan.inline.map((x) => x.id).sort()).toEqual(['d', 'f1', 'o']);
    expect(plan.detail.map((x) => x.id).sort()).toEqual(['ack', 'x']);
  });

  it('tóm tắt giá đổi tách riêng mức tăng mạnh', () => {
    const chips = diffChips({
      baseline_batch_code: 'B-1', baseline_version: 1, same: 10, down: 2, up: 5, up_strong: 2,
      added: 1, removed: 0, currency_changed: 0, strong_threshold_percent: 20,
    } as never).map((c) => c.text);
    expect(chips).toEqual(['10 giá không đổi', '2 giá giảm', '3 giá tăng', '2 giá tăng từ 20%', '1 dòng mới']);
    expect(diffChips(null)[0].text).toContain('lần đầu');
  });

  it('nhớ tên người duyệt, mới nhất lên đầu, không trùng', () => {
    rememberReviewer('Khoa');
    rememberReviewer('Lan');
    rememberReviewer(' Khoa ');
    expect(loadReviewers()).toEqual(['Khoa', 'Lan']);
  });
});

describe('câu gõ tay phải được xác nhận', () => {
  it('xem trước chưa ghi; bấm "Đúng, lưu" mới gửi kèm mã xem trước', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      const reply = body.preview ? { preview: true, preview_token: 'tok-1', summary_vi: 'Giá chưa gồm VAT, mức 8%', scope_sheet: 'Sheet A' } : {};
      return new Response(JSON.stringify(reply));
    });
    wrap(<QuestionCard batchId="b1" question={q({ id: 'v', category: 'VAT' })} index={1} onNotify={() => undefined} />);

    fireEvent.change(screen.getByLabelText('Trả lời câu 1 bằng lời'), { target: { value: 'chưa gồm 8%' } });
    fireEvent.click(screen.getByText('Xem em hiểu thế nào'));
    await screen.findByText('Giá chưa gồm VAT, mức 8%');
    expect(bodies).toHaveLength(1);
    expect(bodies[0].preview).toBe(true);

    fireEvent.click(screen.getByText('Đúng, lưu'));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].preview_token).toBe('tok-1');
    expect(bodies[1].preview).toBeFalsy();
  });
});

describe('duyệt trong hội thoại', () => {
  const summary: AssistantSummary = {
    batch_id: 'b1', batch_code: 'B-2', version_number: 2, batch_status: 'PENDING_REVIEW', partner_name: 'Đại lý A',
    source_filename: 'a.xlsx', total_items: 120, sheet_count: 3, effective_from: null, effective_to: null,
    blockers: [], ready_to_approve: true, autofilled_answers: 0, diff: null,
  };

  it('chưa ghi tên và chưa cam kết thì không bấm được; bấm thì duyệt rồi áp dụng với đúng tên', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!init?.method || init.method === 'GET') return new Response(JSON.stringify({ same: ['B-1'], other: [] }));
      const body = JSON.parse(String(init.body));
      calls.push({ url, body });
      return new Response(JSON.stringify({ status: 'OK', handoff_message: 'Đã áp dụng' }));
    });
    let activated = false;
    wrap(<ApproveCard summary={summary} onNotify={() => undefined} onActivated={() => (activated = true)} />);

    const button = screen.getByRole('button', { name: 'Duyệt & áp dụng' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Gõ tên của bạn'), { target: { value: 'Khoa' } });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await screen.findByText(/Thay bảng đang dùng: B-1/);

    fireEvent.click(button);
    await waitFor(() => expect(activated).toBe(true));
    const approve = calls.find((c) => c.url.endsWith('/approve'));
    const activate = calls.find((c) => c.url.endsWith('/activate'));
    expect(approve?.body.reviewer_name).toBe('Khoa');
    expect(activate?.body.reviewer_name).toBe('Khoa');
    expect(calls.findIndex((c) => c.url.endsWith('/approve'))).toBeLessThan(calls.findIndex((c) => c.url.endsWith('/activate')));
    expect(loadReviewers()).toEqual(['Khoa']);
  });
});
