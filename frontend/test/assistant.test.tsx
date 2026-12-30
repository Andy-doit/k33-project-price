import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { actorName, aiQuoteHolds, coverageLines, answeredQuestions, approvalTodo, blockerInChat, blockerText, diffChips, groupFindings, loadReviewers, readingText, rememberReviewer, supplierQuestion, surchargeCounts } from '@/lib/assistant';
import { FindingsCard } from '@/components/features/assistant/FindingsCard';
import { QuestionCard } from '@/components/features/assistant/QuestionCard';
import { ApproveCard } from '@/components/features/assistant/ApproveCard';
import { DraftTablePanel } from '@/components/features/assistant/DraftTablePanel';
import type { AssistantSummary, BatchSummaryResponse, ClarificationQuestionItem } from '@/types/pricing';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  Element.prototype.scrollIntoView ??= () => undefined;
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

describe('tóm tắt trong hội thoại', () => {
  it('tóm tắt giá đổi tách riêng mức tăng mạnh', () => {
    const chips = diffChips({
      baseline_batch_code: 'B-1', baseline_version: 1, same: 10, down: 2, up: 5, up_strong: 2,
      added: 1, removed: 0, currency_changed: 0, strong_threshold_percent: 20,
    } as never).map((c) => c.text);
    expect(chips).toEqual(['10 giá không đổi', '2 giá giảm', '3 giá tăng', '2 giá tăng từ 20%', '1 dòng mới']);
    expect(diffChips(null)[0].text).toContain('Chưa có bản cũ');
  });

  it('câu đã trả lời: mới nhất trước, gồm cả câu tự điền theo lần trước', () => {
    const list = answeredQuestions([
      q({ id: 'a', status: 'ANSWERED', answered_at: '2026-12-16 01:00:00' }),
      q({ id: 'open' }),
      q({ id: 'b', status: 'AUTO_RESOLVED_BY_SKILL', answered_at: '2026-12-16 02:00:00' }),
    ]);
    expect(list.map((x) => x.id)).toEqual(['b', 'a']);
  });

  it('đếm phụ phí như bước "Đưa vào dùng" cũ, bỏ bảng mã vùng xa', () => {
    expect(
      surchargeCounts([
        { rule_status: 'APPROVED' },
        { rule_status: 'HOLD' },
        { rule_status: 'NEED_REVIEW' },
        { rule_status: 'NEED_REVIEW' },
        { rule_status: 'HOLD', rule_category: 'ZIP_ZONE_MAP' },
      ]),
    ).toEqual({ approved: 1, held: 1, needReview: 2 });
  });

  it('nhớ tên người duyệt, mới nhất lên đầu, không trùng', () => {
    rememberReviewer('Minh');
    rememberReviewer('Lan');
    rememberReviewer(' Minh ');
    expect(loadReviewers()).toEqual(['Minh', 'Lan']);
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

    // Câu có ô nhập riêng thì ô gõ chữ gập lại, mở bằng nút
    fireEvent.click(screen.getByText(/Trả lời bằng lời/));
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

describe('F312: danh sách ô của câu đổi sau lần đồng bộ', () => {
  it('ô đang xem không còn trong câu thì chuyển sang ô đầu của danh sách mới, không đứng ở ô cũ', () => {
    vi.stubGlobal('fetch', async () => new Response('{}'));
    const client = new QueryClient();
    const card = (context: string) => (
      <QueryClientProvider client={client}>
        <Theme>
          <QuestionCard batchId="b1" question={q({ id: 'u', question_key: 'UNREAD_CELLS:Sheet A', context_vi: context })} index={1} onNotify={() => undefined} />
        </Theme>
      </QueryClientProvider>
    );
    const view = render(card('O5=169000, O6=170000'));
    expect(screen.getByRole('button', { name: 'O5' }).getAttribute('aria-pressed')).toBe('true');
    view.rerender(card('O9=171000, O10=172000'));
    expect(screen.getByRole('button', { name: 'O9' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('F307: câu đã trả lời đọc ngày theo kiểu Việt Nam', () => {
  it('câu trả lời lưu ngày dạng 2026-12-27 thì hiện 27/12/2026, như nút đã bấm', () => {
    vi.stubGlobal('fetch', async () => new Response('{}'));
    const answered = q({
      id: 'd',
      category: 'EFFECTIVE_DATE',
      target_sheet: null,
      status: 'ANSWERED',
      answer_raw: 'Áp dụng từ hôm nay (2026-12-27)',
      answered_by: 'TEST',
      answered_at: '2026-12-27 11:00:00',
    });
    wrap(<QuestionCard batchId="b1" question={answered} index={1} onNotify={() => undefined} />);
    expect(screen.getByText('Áp dụng từ hôm nay (27/12/2026)')).toBeTruthy();
    expect(screen.queryByText(/2026-12-27/)).toBeNull();
  });
});

describe('ô chưa đọc: đối chiếu trong hội thoại', () => {
  it('không có ô gõ tay; bấm lựa chọn thì ghi và không lưu làm kinh nghiệm', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') bodies.push(JSON.parse(String(init.body)));
      if (url.includes('/sheet-preview') || url.includes('/preview')) return new Response(JSON.stringify({ is_spreadsheet: false, rows: [], message: 'x' }));
      return new Response('{}');
    });
    const check = q({
      id: 'u',
      question_key: 'UNREAD_CELLS:LOG_EU',
      context_vi: 'C7=144659, D7=179862',
      suggested_options: [
        { value: 'IGNORE', label: 'Đã đối chiếu: không phải giá' },
        { value: 'NEED', label: 'Có cần dùng' },
      ] as never,
    });
    wrap(<QuestionCard batchId="b1" question={check} index={1} onNotify={() => undefined} />);
    expect(screen.queryByLabelText('Trả lời câu 1 bằng lời')).toBeNull();
    expect(screen.getByRole('button', { name: 'D7' })).toBeTruthy();
    fireEvent.click(screen.getByText('Có cần dùng'));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].selected_option_value).toBe('NEED');
    expect(bodies[0].save_to_skill).toBe(false);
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
      if (!init?.method || init.method === 'GET') {
        if (url.includes('replace-preview')) return new Response(JSON.stringify({ effective_from: null, same: [{ name: 'B-1', effective_from: null, lost_sheets: [] }], other: [] }));
        return new Response(JSON.stringify({ mandatory_surcharges: [{ rule_status: 'HOLD' }] }));
      }
      const body = JSON.parse(String(init.body));
      calls.push({ url, body });
      return new Response(JSON.stringify({ status: 'OK', handoff_message: 'Đã áp dụng' }));
    });
    let activated = false;
    wrap(<ApproveCard summary={summary} onNotify={() => undefined} onActivated={() => (activated = true)} />);

    const button = screen.getByRole('button', { name: 'Duyệt & áp dụng' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Gõ tên của bạn'), { target: { value: 'Minh' } });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /chịu trách nhiệm/ }));
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await screen.findByText('B-1');
    expect(screen.getByText('Khoản giữ lại, không dùng để báo giá').nextElementSibling?.textContent).toBe('1');

    fireEvent.click(button);
    await waitFor(() => expect(activated).toBe(true));
    const approve = calls.find((c) => c.url.endsWith('/approve'));
    const activate = calls.find((c) => c.url.endsWith('/activate'));
    expect(approve?.body.reviewer_name).toBe('Minh');
    expect(activate?.body.reviewer_name).toBe('Minh');
    expect(calls.findIndex((c) => c.url.endsWith('/approve'))).toBeLessThan(calls.findIndex((c) => c.url.endsWith('/activate')));
    expect(loadReviewers()).toEqual(['Minh']);
  });
});

describe('bảng giá mở khi cần', () => {
  it('chỉ vào một ô thì tìm đúng ô đó, tô và mở sẵn dòng; có nút đóng', async () => {
    const urls: string[] = [];
    const item = (cell: string) => ({
      id: cell, service_name: 'Dịch vụ thử', service_code: 'S', dest_zone: 'Vùng thử', weight_from: 3, weight_to: 3,
      base_rate: 1000, currency: 'VND', source_sheet_name: 'Sheet A', source_cell_address: cell,
      rule_check_status: 'VALID', rule_violation_reasons: null, raw_text_value: null,
    });
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      if (url.includes('/sheets')) return new Response(JSON.stringify([{ sheetName: 'Sheet A', total: 2, validCount: 2, warningCount: 0, errorCount: 0 }, { sheetName: 'Sheet B', total: 1, validCount: 1, warningCount: 0, errorCount: 0 }]));
      if (url.includes('/diff')) return new Response(JSON.stringify({ baselineBatchCode: null, diffs: {} }));
      return new Response(JSON.stringify({ items: [item('E20')], total: 1 }));
    });
    const onClose = vi.fn();
    wrap(<DraftTablePanel batchId="b1" batchStatus="PENDING_REVIEW" focus={{ sheet: 'Sheet A', cell: 'e20', n: 1 }} onOpenDetail={() => undefined} onClose={onClose} />);

    // Dòng được chỉ tới mở sẵn: thấy ô gốc đầy đủ
    await screen.findByText('Sheet A!E20');
    const itemUrl = urls.find((u) => u.includes('/items?'))!;
    expect(itemUrl).toContain('search=e20');
    expect(itemUrl).toContain('sheet_name=Sheet+A');
    expect((screen.getByLabelText('Tìm trong bảng') as HTMLInputElement).value).toBe('e20');
    fireEvent.click(screen.getByText('Đóng'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('tên ghi vào nhật ký', () => {
  it('chưa ai gõ tên thì ghi "Chưa ghi tên"; có rồi thì ghi tên gần nhất', () => {
    expect(actorName()).toBe('Chưa ghi tên');
    rememberReviewer('Lan');
    rememberReviewer('Minh');
    expect(actorName()).toBe('Minh');
  });
});

type VF = NonNullable<BatchSummaryResponse['validator_findings']>[number];
const drop = (cell: string, weight: number, rate: number, prev: number, over: Partial<VF> = {}): VF => ({
  code: 'PRICE_DROP',
  severity: 'WARNING',
  sheetName: 'Sheet A',
  cellAddress: cell,
  titleVi: 'Giá giảm khi cân nặng hơn',
  detailVi: '',
  key: `PRICE_DROP|Sheet A|${cell}`,
  reviewed: false,
  answered: false,
  must_confirm: true,
  meta: { weight, rate, floorRate: prev, prevCell: 'C1', prevWeight: weight - 1 },
  ...over,
});

describe('gom cảnh báo giá giảm', () => {
  it('đọc số từ meta, hoặc từ câu mô tả khi bảng cũ chưa có meta; lệch từ 20% phải xem riêng', () => {
    const old = drop('E9', 0, 0, 0, {
      meta: undefined,
      detailVi: 'Ô E9 (5,5kg = 80.000) thấp hơn mốc nhẹ hơn E8 (5kg = 100.000)',
    });
    const [g, other] = groupFindings([
      drop('E7', 3, 95, 100),
      old,
      { ...drop('X1', 1, 1, 1), code: 'PRICE_CHANGED', key: 'PC|X1' },
      drop('E5', 2, 90, 100),
    ]);
    expect(g.drops.map((d) => d.cell)).toEqual(['E5', 'E7', 'E9']);
    expect(g.drops.map((d) => d.dropPercent)).toEqual([10, 5, 20]);
    expect(g.drops.map((d) => d.lookAlone)).toEqual([false, false, true]);
    expect(g.drops[2]).toMatchObject({ weight: 5.5, rate: 80000, prevCell: 'E8', prevRate: 100000 });
    expect(other.code).toBe('PRICE_CHANGED');
    expect(other.drops).toHaveLength(0);

    const text = supplierQuestion(g, 'NCC Mẫu');
    expect(text).toContain('bên NCC Mẫu');
    expect(text).toContain('- Ô E9 (5,5 kg) giá 80.000, thấp hơn ô E8 (5 kg) giá 100.000');

    // bảng cũ chưa có meta, giá ngoại tệ có phần lẻ
    const usd = groupFindings([drop('B3', 0, 0, 0, { meta: undefined, detailVi: 'Ô B3 (2kg = 12,5) thấp hơn mốc nhẹ hơn B2 (1,5kg = 14,25, lệch -1,75).' })]);
    expect(usd[0].drops[0]).toMatchObject({ rate: 12.5, prevRate: 14.25, prevWeight: 1.5 });
  });

  it('nút nhóm chỉ xác nhận các ô lệch nhỏ, kèm tên người xác nhận; ô lệch lớn bấm riêng', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response('{}');
    });
    rememberReviewer('Người thử');
    const shown: Array<string | undefined> = [];
    wrap(
      <FindingsCard
        batchId="b1"
        findings={[drop('E5', 2, 90, 100), drop('E7', 3, 95, 100), drop('E9', 4, 50, 100)]}
        onShowSheet={(_s, cell) => shown.push(cell)}
        onOpenDetail={() => undefined}
        onNotify={() => undefined}
      />,
    );
    fireEvent.click(screen.getByLabelText('Xem ô E9 trong bảng'));
    expect(shown).toEqual(['E9']);

    fireEvent.click(screen.getByText('Đúng như file (2 ô)'));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ keys: ['PRICE_DROP|Sheet A|E5', 'PRICE_DROP|Sheet A|E7'], done: true, reviewer_name: 'Người thử' });

    fireEvent.click(screen.getByLabelText('Ô E9 đúng như file'));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].keys).toEqual(['PRICE_DROP|Sheet A|E9']);
  });

  it('trình duyệt không cho chép thì hiện câu hỏi đủ dòng để tự chép', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    wrap(
      <FindingsCard batchId="b1" findings={[drop('E5', 2, 90, 100)]} onShowSheet={() => undefined} onOpenDetail={() => undefined} onNotify={() => undefined} />,
    );
    fireEvent.click(screen.getByText('Chép câu hỏi gửi đại lý'));
    const box = (await screen.findByRole('textbox')) as HTMLTextAreaElement;
    expect(box.value.split('\n')).toHaveLength(3);
  });
});

describe('việc chặn duyệt nói theo màn trợ lý', () => {
  const blocker = (code: Parameters<typeof blockerText>[0]['code'], count = 4) => ({ code, count, message: `câu máy chủ ${code}` });

  it('việc làm trong hội thoại chỉ đúng nút ở đây, không nhắc màn cũ', () => {
    const text = blockerText(blocker('UNCONFIRMED_FINDINGS'), false);
    expect(text).toContain('Đúng như file');
    expect(text).not.toMatch(/bước 2|Đúng rồi/);
    expect(blockerInChat(blocker('UNCONFIRMED_FINDINGS'), false)).toBe(true);
  });

  it('PPXD/VAT: còn câu hỏi ở đây thì làm ở đây, hết câu thì sang màn chi tiết', () => {
    expect(blockerInChat(blocker('UNVERIFIED_TAX'), true)).toBe(true);
    expect(blockerInChat(blocker('UNVERIFIED_TAX'), false)).toBe(false);
    expect(blockerText(blocker('UNVERIFIED_TAX', 2164), false)).toContain('2.164');
  });

  it('chỉ thiếu PPXD thì không nhắc VAT', () => {
    const tax = { ...blocker('UNVERIFIED_TAX', 88), tax: { fuel_rows: 88, vat_rows: 0 } };
    expect(blockerText(tax, true)).toBe('Còn 88 dòng chưa rõ PPXD: trả lời câu PPXD ở trên.');
  });

  it('dòng thiếu PPXD ghép vào dòng câu hỏi khi câu PPXD đang mở ở đây, không thành một việc riêng', () => {
    const tax = { ...blocker('UNVERIFIED_TAX', 88), tax: { fuel_rows: 88, vat_rows: 0 } };
    const todo = approvalTodo([blocker('OPEN_QUESTIONS', 4), tax], true);
    expect(todo).toEqual([{ key: 'OPEN_QUESTIONS', text: 'Còn 4 câu hỏi chưa trả lời (trong đó câu PPXD áp cho 88 dòng giá).' }]);
    expect(approvalTodo([blocker('OPEN_QUESTIONS', 4), tax], false)).toHaveLength(2);
  });

  it('dòng AI không gọi điểm nên xem là câu hỏi cần trả lời', () => {
    const reading = { ai_used: true, ai_status: 'SUCCESS', ai_sheets: 3, ai_failed_sheets: [], ai_suggested_fees: 0, skill_code: null, skill_summary: null };
    expect(readingText({ ...reading, ai_questions: 5, ai_required_questions: 0 })[0]).toContain('gợi ý 5 điểm nên xem (không bắt buộc)');
    expect(readingText({ ...reading, ai_questions: 5, ai_required_questions: 2 })[0]).toContain('nêu 2 câu bắt buộc và 3 điểm nên xem');
  });

  it('việc ở màn chi tiết và mã mới giữ nguyên câu của máy chủ', () => {
    expect(blockerInChat(blocker('REMOTE_ZIPS'), true)).toBe(false);
    expect(blockerText(blocker('REMOTE_ZIPS'), true)).toBe('câu máy chủ REMOTE_ZIPS');
    expect(blockerText({ code: 'MA_MOI' as never, count: 1, message: 'câu mới' }, true)).toBe('câu mới');
  });

  it('chưa có bản cùng dịch vụ thì không gọi là đại lý lần đầu', () => {
    expect(diffChips(null)[0].text).toBe('Chưa có bản cũ cùng dịch vụ để so');
  });
});

describe('aiQuoteHolds', () => {
  it('nói rõ sheet nào khóa báo giá vì câu AI nào; câu chưa trả lời hoặc không khóa thì không nêu', () => {
    const q = (over: Partial<ClarificationQuestionItem>) =>
      ({ question_key: 'AI_AUDIT:X', status: 'ANSWERED', answer_payload: { hold_quote: true }, target_sheet: 'AIR X', question_vi: 'Phí pin lấy mức nào?', ...over }) as ClarificationQuestionItem;
    expect(
      aiQuoteHolds([
        q({}),
        q({ target_sheet: null }),
        q({ status: 'OPEN' }),
        q({ answer_payload: { option_value: 'AI_KEEP' } }),
        q({ question_key: 'VAL:X' }),
      ]),
    ).toEqual([
      'Sheet "AIR X" đang khóa báo giá vì câu: "Phí pin lấy mức nào?". Khi đã chốt, trả lời lại câu đó để mở.',
      'Cả bảng đang khóa báo giá vì câu: "Phí pin lấy mức nào?". Khi đã chốt, trả lời lại câu đó để mở.',
    ]);
  });
});

describe('coverageLines', () => {
  const cov = (sheet: string, over: Record<string, unknown> = {}) => ({
    sheet, rowsTotal: 10, rowsSent: 10, noteRowsTotal: 3, noteRowsSent: 3, cutCells: 0, compacted: false, failed: false, ...over,
  });
  it('sheet AI không đọc được không tính là "đọc đủ"; quá 5 sheet thiếu thì nói còn bao nhiêu', () => {
    expect(coverageLines([cov('A'), cov('B', { failed: true })])).toEqual(['AI đã đọc đủ mọi dòng có chữ (ghi chú, chính sách) ở 1 sheet.']);
    expect(coverageLines([cov('B', { failed: true })])).toEqual([]);
    const many = coverageLines(['1', '2', '3', '4', '5', '6', '7'].map((n) => cov(n, { compacted: true })));
    expect(many).toHaveLength(6);
    expect(many.at(-1)).toMatch(/và 2 sheet khác/);
  });
});

describe('F35: thông báo sau khi chọn ghi ngày kiểu Việt Nam', () => {
  it('bấm lựa chọn có ngày thì thông báo ghi 23/12/2026, không ghi 2026-12-23', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}'));
    const notices: string[] = [];
    const question = q({ id: 'd', suggested_options: [{ value: 'TODAY', label: 'Áp dụng từ hôm nay (2026-12-23)' }] as never });
    wrap(<QuestionCard batchId="b1" question={question} index={1} onNotify={(n) => notices.push(n.message)} />);
    fireEvent.click(screen.getByText('Áp dụng từ hôm nay (23/12/2026)'));
    await waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]).toBe('Đã ghi: Áp dụng từ hôm nay (23/12/2026)');
  });
});

describe('D3/D10 danh sách bảng chờ duyệt', () => {
  it('số câu còn mở lấy từ danh sách bảng, không gọi câu hỏi của từng bảng', async () => {
    const { AssistantTab } = await import('@/components/features/assistant/AssistantTab');
    const urls: string[] = [];
    const batch = (id: string, open: number) => ({
      id, batch_code: `BAT-${id}`, batch_status: 'PENDING_REVIEW', partner_name: `Đại lý TEST ${id}`, partner_id: 'TEST',
      source_filename: `${id}.xlsx`, total_rows_extracted: 10, valid_rows_count: 10, warning_rows_count: 0, open_question_count: open,
    });
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      if (url.endsWith('/api/v1/intake/batches')) return new Response(JSON.stringify([batch('b1', 3), batch('b2', 0), batch('b3', 1)]));
      return new Response(JSON.stringify([]));
    });
    wrap(<AssistantTab selectedBatchId="" onSelectBatch={() => undefined} onOpenDetail={() => undefined} onOpenRates={() => undefined} onNotify={() => undefined} />);
    expect(await screen.findByText(/Còn 3 câu hỏi/)).toBeTruthy();
    expect(screen.getByText(/Còn 1 câu hỏi/)).toBeTruthy();
    expect(screen.getByText(/Đang chờ duyệt/)).toBeTruthy();
    expect(urls.filter((u) => u.includes('/clarifications'))).toEqual([]);
  });
});
