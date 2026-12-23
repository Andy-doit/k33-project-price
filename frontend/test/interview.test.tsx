import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { buildInterview, copyFrom, defaultChoice, similarSheet, toAnswer } from '@/lib/interview';
import { SheetInterview } from '@/components/features/assistant/SheetInterview';
import type { ClarificationQuestionItem } from '@/types/pricing';

const q = (o: Partial<ClarificationQuestionItem>): ClarificationQuestionItem => ({
  id: o.question_key ?? 'x', batch_id: 'b1', question_key: 'X', category: 'AI_NOTE', severity: 'BLOCKER', target_sheet: null,
  target_cell_or_ref: null, related_rule_id: null, question_vi: 'Câu hỏi', context_vi: null, suggested_options: [], status: 'OPEN',
  answer_raw: null, answer_payload: null, answered_by: null, answered_at: null, save_to_skill: true, ...o,
});
const stepOptions = [
  { label: 'Làm tròn 1 kg (theo xác nhận trước)', value: 'STEP_1', action: 'SET_WEIGHT_STEP', payload: {}, suggested: true },
  { label: 'Làm tròn 0,5 kg', value: 'STEP_HALF', action: 'SET_WEIGHT_STEP', payload: {} },
  { label: 'Chưa rõ – hỏi đại lý', value: 'ASK_SUPPLIER', action: 'SET_WEIGHT_STEP', payload: {} },
];

const questions = [
  q({ question_key: 'BATCH_EFFECTIVE_FROM', category: 'EFFECTIVE_DATE', question_vi: 'Ngày hiệu lực?' }),
  q({ question_key: 'REMOTE_ZIP_GROUP:Remote:1', category: 'REMOTE_ZIP', target_sheet: 'Remote' }),
  // AIR A đã xong: VAT 8%, làm tròn 0,5 kg
  q({ question_key: 'SHEET_VAT:AIR A', category: 'VAT', target_sheet: 'AIR A', status: 'ANSWERED', answer_raw: 'Chưa gồm 8%',
    answer_payload: { vat_status: 'EXCL', vat_rate_percent: 8 } }),
  q({ question_key: 'RULE_WEIGHT_STEP:AIR A', category: 'PRICING_RULE', severity: 'RECOMMENDED', target_sheet: 'AIR A', status: 'ANSWERED',
    answer_raw: 'Làm tròn 0,5 kg', answer_payload: { option_value: 'STEP_HALF' }, suggested_options: stepOptions }),
  // AIR B còn mở cả ba loại
  q({ question_key: 'UNREAD_CELLS:AIR B', target_sheet: 'AIR B', question_vi: 'Còn 3 ô chưa đọc' }),
  q({ question_key: 'RULE_WEIGHT_STEP:AIR B', category: 'PRICING_RULE', severity: 'RECOMMENDED', target_sheet: 'AIR B', suggested_options: stepOptions }),
  q({ question_key: 'SHEET_VAT:AIR B', category: 'VAT', target_sheet: 'AIR B', question_vi: 'Sheet "AIR B": chưa rõ VAT' }),
  q({ question_key: 'VAL:DIM:AIR B', severity: 'RECOMMENDED', target_sheet: 'AIR B', question_vi: 'Chưa ghi hệ số DIM' }),
];

describe('hỏi theo từng sheet', () => {
  it('việc chung, vùng xa, từng sheet tách riêng; một con số tổng; câu chọn nhanh lên trước', () => {
    const iv = buildInterview(questions);
    expect(iv.general.map((x) => x.question_key)).toEqual(['BATCH_EFFECTIVE_FROM']);
    expect(iv.remote).toHaveLength(1);
    expect(iv.sheets.map((s) => [s.sheet, s.status])).toEqual([['AIR A', 'DONE'], ['AIR B', 'OPEN']]);
    const b = iv.sheets[1];
    expect(b.open.map((x) => x.question_key)).toEqual(['SHEET_VAT:AIR B', 'RULE_WEIGHT_STEP:AIR B', 'UNREAD_CELLS:AIR B']);
    expect(b.optional.map((x) => x.question_key)).toEqual(['VAL:DIM:AIR B']);
    expect(iv.openCount).toBe(5);
    expect(iv.doneSheets).toBe(1);
  });

  it('chọn sẵn gợi ý của đại lý; "Giống AIR A" chỉ điền cùng loại câu, chưa ghi', () => {
    const iv = buildInterview(questions);
    const [a, b] = iv.sheets;
    const rule = b.open[1];
    expect(defaultChoice(rule)).toEqual({ value: 'STEP_1' });
    expect(similarSheet(b, iv.sheets)).toBe(a);
    const copied = copyFrom(b, a);
    expect(copied).toEqual({ 'SHEET_VAT:AIR B': { mode: 'EXCL', rate: '8' }, 'RULE_WEIGHT_STEP:AIR B': { value: 'STEP_HALF' } });
    expect(toAnswer(b.open[0], copied['SHEET_VAT:AIR B'])).toEqual({ question_id: 'SHEET_VAT:AIR B', payload: { vat_status: 'EXCL', vat_rate_percent: 8 } });
  });

  it('VAT "chưa rõ – hỏi đại lý" gửi VAT_HOLD, sheet thành chờ đại lý, câu đã trả lời mở lại đúng lựa chọn', () => {
    const vatHold = { label: 'Chưa rõ – hỏi đại lý', value: 'VAT_HOLD', action: 'SET_VAT', payload: { vat_status: 'UNKNOWN' } };
    const open = q({ question_key: 'SHEET_VAT:AIR C', category: 'VAT', target_sheet: 'AIR C', suggested_options: [vatHold] });
    expect(toAnswer(open, { mode: 'HOLD' })).toEqual({ question_id: 'SHEET_VAT:AIR C', selected_option_value: 'VAT_HOLD' });
    const held = q({ ...open, status: 'ANSWERED', answer_payload: { option_value: 'VAT_HOLD', vat_status: 'UNKNOWN' } });
    expect(defaultChoice(held)).toEqual({ mode: 'HOLD', rate: '' });
    expect(buildInterview([held]).sheets[0].status).toBe('WAITING_SUPPLIER');
  });

  it('câu không bắt buộc của cả file và của sheet chỉ có phụ phí không bị rơi mất; câu AI lên trước', () => {
    const iv = buildInterview([
      ...questions,
      q({ question_key: 'VAL:UNREAD_OBJECTS:Cả file', severity: 'RECOMMENDED', target_sheet: null }),
      q({ question_key: 'AI_AUDIT:FEES', severity: 'RECOMMENDED', target_sheet: null }),
      q({ question_key: 'VAL:GAP:Phụ phí', severity: 'RECOMMENDED', target_sheet: 'Phụ phí' }),
      q({ question_key: 'AI_AUDIT:OLD', severity: 'RECOMMENDED', target_sheet: null, status: 'ANSWERED' }),
    ]);
    expect(iv.optional.map((x) => x.question_key)).toEqual(['AI_AUDIT:FEES', 'VAL:UNREAD_OBJECTS:Cả file', 'VAL:GAP:Phụ phí']);
    expect(iv.sheets.map((s) => s.sheet)).toEqual(['AIR A', 'AIR B']);
    expect(iv.sheets[1].optional.map((x) => x.question_key)).toEqual(['VAL:DIM:AIR B']);
    expect(iv.openCount).toBe(5);
  });
});

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('thẻ hỏi theo sheet', () => {
  it('sheet còn việc tự mở; "Giống AIR A" rồi "Xác nhận và tiếp tục" gửi đúng câu', async () => {
    const writes: Array<{ answers: unknown }> = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') writes.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ answered: 2, failed: [], questions: [] }), { status: 200 });
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <SheetInterview batchId="b1" interview={buildInterview(questions)} rules={undefined} editable onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Từng sheet · 1/2 sheet xong')).toBeTruthy();
    // AIR B mở sẵn: VAT chưa chọn nên nút còn ghi số câu
    expect(screen.getByText('Xác nhận 1/2 câu')).toBeTruthy();
    fireEvent.click(screen.getByText('Giống AIR A'));
    fireEvent.click(await screen.findByText('Xác nhận và tiếp tục'));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].answers).toEqual([
      { question_id: 'SHEET_VAT:AIR B', payload: { vat_status: 'EXCL', vat_rate_percent: 8 } },
      { question_id: 'RULE_WEIGHT_STEP:AIR B', selected_option_value: 'STEP_HALF' },
    ]);
  });
});

describe('câu cần hỏi đại lý', () => {
  it('gom câu chọn "hỏi đại lý" (quy tắc, PPXD, VAT), viết lại cho đại lý đọc được', async () => {
    const { supplierQuestions, supplierMessage } = await import('@/lib/interview');
    const list = supplierQuestions([
      q({ question_key: 'RULE_WEIGHT_STEP:AIR B', category: 'PRICING_RULE', target_sheet: 'AIR B', status: 'ANSWERED',
        question_vi: 'Sheet "AIR B": hàng trên 20 kg làm tròn thế nào?', suggested_options: stepOptions, answer_payload: { option_value: 'ASK_SUPPLIER' } }),
      q({ question_key: 'SHEET_FUEL:AIR C', category: 'FUEL', target_sheet: 'AIR C', status: 'ANSWERED', answer_payload: { option_value: 'FUEL_HOLD' } }),
      q({ question_key: 'SHEET_VAT:AIR A', category: 'VAT', target_sheet: 'AIR A', status: 'ANSWERED', answer_payload: { vat_status: 'EXCL', vat_rate_percent: 8 } }),
    ]);
    expect(list.map((x) => [x.sheet, x.text])).toEqual([
      ['AIR B', 'hàng trên 20 kg làm tròn thế nào? (Làm tròn 1 kg / Làm tròn 0,5 kg)'],
      ['AIR C', 'Giá đã gồm phụ phí xăng dầu (PPXD) chưa? Nếu chưa thì thu thêm bao nhiêu %?'],
    ]);
    expect(supplierMessage('NCC thử', 'thu.xlsx', list)).toContain('2. Sheet AIR C: Giá đã gồm');
    // F41: câu quy tắc sửa được sau khi duyệt; câu PPXD/VAT thì không
    expect(list.map((x) => x.lateEditable)).toEqual([true, false]);
  });

  it('F41: bảng đã duyệt mà còn câu PPXD chờ đại lý thì hướng dẫn tạo bản chỉnh sửa, không bảo "Sửa câu trả lời"', async () => {
    const { SupplierQuestionsCard } = await import('@/components/features/assistant/SupplierQuestionsCard');
    const list = [{ id: 'f', sheet: 'AIR C', text: 'PPXD?', lateEditable: false }];
    const { unmount } = render(<SupplierQuestionsCard list={list} partnerName="NCC thử" filename="thu.xlsx" approved onNotify={() => undefined} />);
    expect(screen.getByText(/Tạo bản chỉnh sửa/)).toBeTruthy();
    expect(screen.queryByText(/bấm "Sửa câu trả lời"/)).toBeNull();
    unmount();
    render(<SupplierQuestionsCard list={[{ ...list[0], lateEditable: true }]} partnerName="NCC thử" filename="thu.xlsx" approved onNotify={() => undefined} />);
    expect(screen.getByText(/bấm "Sửa câu trả lời"/)).toBeTruthy();
    expect(screen.queryByText(/Tạo bản chỉnh sửa/)).toBeNull();
  });
});

describe('câu VAT chỉ ra ô có câu gốc trong file', () => {
  it('lấy ô từ ngữ cảnh máy chủ ghi; không có thì không hiện gì', async () => {
    const { taxSourceRef } = await import('@/lib/interview');
    expect(taxSourceRef('Có 135/135 dòng ghi chưa gồm VAT, còn thiếu mức %. Câu VAT trong file: Ô B58 · Sheet AIR CT-USA.')).toBe('Ô B58 · Sheet AIR CT-USA');
    expect(taxSourceRef('Có 3/3 dòng trong sheet đang ở trạng thái VAT = UNKNOWN.')).toBeNull();
    expect(taxSourceRef(null)).toBeNull();
  });
});

describe('ô % VAT không giành focus lúc mở trang', () => {
  it('mở sẵn "Cộng thêm %" thì chưa đưa con trỏ vào; người dùng bấm chọn thì mới đưa', () => {
    const vat = q({ question_key: 'SHEET_VAT:AIR C', category: 'VAT', target_sheet: 'AIR C',
      question_vi: 'Sheet "AIR C": file ghi giá chưa gồm VAT nhưng không chốt một mức. Cộng thêm bao nhiêu %?',
      suggested_options: [{ label: 'Chưa rõ', value: 'VAT_HOLD', action: 'SET_VAT', payload: { vat_status: 'UNKNOWN' } }] });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Theme>
          <SheetInterview batchId="b1" interview={buildInterview([vat])} rules={undefined} editable onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>,
    );
    const rate = screen.getByLabelText('Mức % VAT sheet AIR C');
    expect(document.activeElement).not.toBe(rate);
    fireEvent.click(screen.getByRole('radio', { name: 'Đã gồm trong giá' }));
    fireEvent.click(screen.getByRole('radio', { name: /Cộng thêm %/ }));
    expect(document.activeElement).toBe(screen.getByLabelText('Mức % VAT sheet AIR C'));
  });
});
