import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Theme } from '@radix-ui/themes';
import { MarkupControl } from '@/components/primitives/MarkupControl';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

function Harness({ seen }: { seen: number[] }) {
  const [v, setV] = useState(15);
  return (
    <Theme>
      <MarkupControl id="m" value={v} onChange={(n) => { seen.push(n); setV(n); }} />
      <output aria-label="mức đang dùng">{v}</output>
    </Theme>
  );
}

describe('ô % biên lãi', () => {
  it('F94: gõ "12,5" là 12,5%, không thành 125%', () => {
    const seen: number[] = [];
    render(<Harness seen={seen} />);
    const box = screen.getByRole('textbox', { name: /Nhập % biên lãi/ }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: '12,5' } });
    expect(box.value).toBe('12,5');
    expect(screen.getByLabelText('mức đang dùng').textContent).toBe('12.5');
    expect(sessionStorage.getItem('k33_markup_percent')).toBe('12.5');
  });

  it('F94: xoá trắng ô không tự thành 0%; rời ô thì ô hiện lại mức đang dùng', () => {
    const seen: number[] = [];
    render(<Harness seen={seen} />);
    const box = screen.getByRole('textbox', { name: /Nhập % biên lãi/ }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: '' } });
    expect(seen).toEqual([]);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    fireEvent.blur(box);
    expect(box.value).toBe('15');
  });

  it('bấm nút mức có sẵn thì ô theo mức mới', () => {
    const seen: number[] = [];
    render(<Harness seen={seen} />);
    fireEvent.click(screen.getByRole('radio', { name: '+8%' }));
    expect((screen.getByRole('textbox', { name: /Nhập % biên lãi/ }) as HTMLInputElement).value).toBe('8');
  });
});
