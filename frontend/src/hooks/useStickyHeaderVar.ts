'use client';

import { useCallback } from 'react';

/** Tên biến CSS giữ chiều cao thanh đầu trang đang dính trên cùng (0px khi nó cuộn đi theo trang). */
export const APP_HEADER_VAR = '--app-header-h';

/**
 * Gắn vào thanh đầu trang: ghi chiều cao của nó vào biến `--app-header-h` trên <html>,
 * để các thanh dính bên trong trang (vd. thanh trên của màn hội thoại) dính ngay dưới nó thay vì bị nó che.
 * Thanh đầu trang không dính (điện thoại) thì biến là 0px. Đổi cỡ màn hay nội dung xuống dòng thì đo lại.
 */
export function useStickyHeaderVar() {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const root = document.documentElement;
    const update = () => {
      const sticky = getComputedStyle(el).position === 'sticky';
      root.style.setProperty(APP_HEADER_VAR, sticky ? `${el.offsetHeight}px` : '0px');
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(el);
    // Qua mốc sm thì thanh đổi giữa dính / không dính mà chưa chắc đổi cỡ: đo lại khi đổi cỡ cửa sổ
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      root.style.removeProperty(APP_HEADER_VAR);
    };
  }, []);
}
