import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { APP_HEADER_VAR, useStickyHeaderVar } from '@/hooks/useStickyHeaderVar';

/** Thanh đầu trang giả: `position` và chiều cao đặt từ test (jsdom không tính layout). */
function Header({ position, height }: { position: string; height: number }) {
  const ref = useStickyHeaderVar();
  return (
    <header
      ref={(el) => {
        if (el) {
          el.style.position = position;
          Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => height });
        }
        return ref(el);
      }}
    >
      Thanh đầu trang
    </header>
  );
}

const readVar = () => document.documentElement.style.getPropertyValue(APP_HEADER_VAR);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useStickyHeaderVar: thanh dính trong trang nằm dưới thanh đầu trang, không bị nó che', () => {
  it('thanh đầu trang dính trên cùng thì biến bằng chiều cao của nó', () => {
    render(<Header position="sticky" height={65} />);
    expect(readVar()).toBe('65px');
  });

  it('thanh đầu trang cuộn đi theo trang (điện thoại) thì biến là 0px', () => {
    render(<Header position="static" height={205} />);
    expect(readVar()).toBe('0px');
  });

  it('nội dung xuống dòng làm thanh cao lên thì đo lại; gỡ trang thì xoá biến', () => {
    let notify: () => void = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          notify = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    let height = 65;
    function Growing() {
      const ref = useStickyHeaderVar();
      return (
        <header
          ref={(el) => {
            if (el) {
              el.style.position = 'sticky';
              Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => height });
            }
            return ref(el);
          }}
        />
      );
    }
    const view = render(<Growing />);
    expect(readVar()).toBe('65px');
    height = 110;
    notify();
    expect(readVar()).toBe('110px');
    view.unmount();
    expect(readVar()).toBe('');
  });
});
