import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useFocusRescue } from '@/hooks/useFocusRescue';

afterEach(cleanup);

/** Mô phỏng danh sách câu hỏi: bấm "Trả lời" là thẻ đó biến mất (như sau khi máy chủ ghi xong). */
function Cards({ initial, keepCardOnAnswer = false }: { initial: string[]; keepCardOnAnswer?: boolean }) {
  const keep = useFocusRescue();
  const [open, setOpen] = useState(initial);
  const [done, setDone] = useState<string[]>([]);
  return (
    <div ref={keep}>
      <section aria-label="Tóm tắt" tabIndex={-1} data-focus-fallback>
        Còn {open.length} câu
      </section>
      <button type="button">Ngoài thẻ</button>
      {open.map((id) => (
        <div key={id} role="group" aria-label={`Câu ${id}`} tabIndex={-1} data-focus-card>
          {done.includes(id) ? (
            <p>Đã ghi</p>
          ) : (
            <button type="button" onClick={() => (keepCardOnAnswer ? setDone((d) => [...d, id]) : setOpen((o) => o.filter((x) => x !== id)))}>
              Trả lời {id}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

describe('giữ focus khi thẻ câu hỏi biến mất (FOCUS-4)', () => {
  it('trả lời một câu: focus sang câu kế tiếp, không rơi về đầu trang', async () => {
    render(<Cards initial={['A', 'B', 'C']} />);
    const btn = screen.getByRole('button', { name: 'Trả lời B' });
    btn.focus();
    fireEvent.click(btn);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Câu C' })));
  });

  it('câu cuối danh sách: focus câu trước; hết câu: focus phần tóm tắt', async () => {
    render(<Cards initial={['A', 'B']} />);
    const b = screen.getByRole('button', { name: 'Trả lời B' });
    b.focus();
    fireEvent.click(b);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Câu A' })));
    const a = screen.getByRole('button', { name: 'Trả lời A' });
    a.focus();
    fireEvent.click(a);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Tóm tắt' })));
  });

  it('thẻ còn nhưng nút đã đổi thành "Đã ghi": focus chính thẻ đó', async () => {
    render(<Cards initial={['A', 'B']} keepCardOnAnswer />);
    const a = screen.getByRole('button', { name: 'Trả lời A' });
    a.focus();
    fireEvent.click(a);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Câu A' })));
  });

  it('người dùng đã tự đặt focus chỗ khác thì không giành lại', async () => {
    render(<Cards initial={['A', 'B']} />);
    const a = screen.getByRole('button', { name: 'Trả lời A' });
    a.focus();
    const outside = screen.getByRole('button', { name: 'Ngoài thẻ' });
    // Bấm trả lời rồi chuyển focus đi trước khi thẻ biến mất
    fireEvent.click(a);
    outside.focus();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(outside);
  });

  it('câu hỏi nằm trong một sheet: trả lời câu cuối của sheet thì focus về sheet đó, không nhảy sang sheet sau', async () => {
    function Sheets() {
      const keep = useFocusRescue();
      const [inner, setInner] = useState(true);
      return (
        <div ref={keep}>
          <ul>
            <li data-focus-card>
              <button type="button">Sheet 1</button>
              {inner && (
                <div role="group" aria-label="Câu trong sheet 1" tabIndex={-1} data-focus-card>
                  <button type="button" onClick={() => setInner(false)}>
                    Trả lời
                  </button>
                </div>
              )}
            </li>
            <li data-focus-card>
              <button type="button">Sheet 2</button>
            </li>
          </ul>
        </div>
      );
    }
    render(<Sheets />);
    const btn = screen.getByRole('button', { name: 'Trả lời' });
    btn.focus();
    fireEvent.click(btn);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sheet 1' })));
  });
});
