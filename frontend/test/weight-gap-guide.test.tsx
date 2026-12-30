import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@radix-ui/themes';
import { FindingsPanel, type Finding } from '@/components/features/FindingsPanel';

afterEach(cleanup);

// Cảnh báo TEST, chữ theo đúng mẫu weightGapText của backend
const gap = (from: number, to: number, key: string): Finding => ({
  code: 'WEIGHT_GAP', severity: 'WARNING', sheetName: 'TEST SHEET', cellAddress: 'B5', key, reviewed: false, answered: false, must_confirm: false,
  titleVi: `Khoảng hở cân nặng ${from}–${to}kg (TEST SHEET)`,
  detailVi: `Bảng không có dòng cho cân nặng lẻ nằm giữa các mốc: ${from}–${to}kg (VD: ${from + 0.5}kg). Chưa có quy tắc tự làm tròn lên hay lấy mốc dưới — cần xác nhận với hãng. Các mức cân này đang bị khoá khi báo giá.`,
});

function openGuide(findings: Finding[]) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Theme>
        <FindingsPanel
          batchId="b-test" findings={findings} rateSheets={['TEST SHEET']} locked={false}
          onOpenPrices={() => undefined} onGoTasks={() => undefined} onEditPrice={() => undefined} onReview={() => undefined} saving={false}
        />
      </Theme>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Thiếu giá cho một khoảng cân/ }));
  return screen.getByText('Làm gì:').parentElement!.textContent ?? '';
}

describe('góp ý v1 S-02: hướng dẫn khoảng hở cân không chỉ tới câu hỏi không có', () => {
  it('khoảng hở 10–11 kg: không bảo đi trả lời câu "làm tròn thế nào"', () => {
    const todo = openGuide([gap(10, 11, 'k1')]);
    expect(todo).toContain('Khoảng hở dưới 20 kg không có câu đó');
    expect(todo).not.toContain('trả lời câu "làm tròn thế nào"');
  });

  it('khoảng hở 20,5–21 kg: vẫn chỉ tới câu "làm tròn thế nào"', () => {
    const todo = openGuide([gap(20.5, 21, 'k2')]);
    expect(todo).toContain('trả lời câu "làm tròn thế nào"');
    expect(todo).not.toContain('dưới 20 kg');
  });

  it('có cả hai loại: nói cả hai', () => {
    const todo = openGuide([gap(10, 11, 'k1'), gap(44, 45, 'k3')]);
    expect(todo).toContain('trả lời câu "làm tròn thế nào"');
    expect(todo).toContain('Khoảng hở dưới 20 kg không có câu đó');
  });
});
