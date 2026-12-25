import { useCallback } from 'react';

const CARD = '[data-focus-card]';
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

/** Thẻ có tabIndex thì focus chính nó, không thì focus phần tử bấm được đầu tiên bên trong (vd nút mở sheet). */
const focusTarget = (card: HTMLElement): HTMLElement | null => (card.hasAttribute('tabindex') ? card : card.querySelector<HTMLElement>(FOCUSABLE));

/**
 * FOCUS-4: trả lời xong thì nút vừa bấm (hay cả thẻ câu hỏi) bị gỡ khỏi trang, focus rơi về đầu trang
 * và người dùng bàn phím phải Tab lại từ đầu. Gắn ref này vào khung chứa các thẻ `data-focus-card`:
 * phần tử đang có focus bị gỡ thì đưa focus tới chính thẻ đó (nếu còn), thẻ kế / trước cùng cấp,
 * thẻ chứa nó (vd sheet chứa câu hỏi), thẻ kế / trước trong trang, cuối cùng là chỗ `data-focus-fallback`. Người dùng đã tự focus chỗ khác thì không giành lại.
 */
export function useFocusRescue() {
  return useCallback((root: HTMLElement | null) => {
    if (!root) return;
    let last: { el: HTMLElement; around: HTMLElement[] } | null = null;
    let keyboard = false;
    const remember = (e: Event) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (!el || !root.contains(el)) return;
      const card = el.closest<HTMLElement>(CARD);
      if (!card) {
        last = { el, around: [] };
        return;
      }
      // Thẻ lồng trong thẻ (câu hỏi trong một sheet): ưu tiên ở lại sheet đó trước khi sang sheet khác
      const scopeOf = (c: HTMLElement) => c.parentElement?.closest<HTMLElement>(CARD) ?? null;
      const parent = scopeOf(card);
      const all = Array.from(root.querySelectorAll<HTMLElement>(CARD));
      const siblings = all.filter((c) => scopeOf(c) === parent);
      const i = siblings.indexOf(card);
      const g = all.indexOf(card);
      last = { el, around: [card, siblings[i + 1], siblings[i - 1], parent, all[g + 1], all[g - 1]].filter((c): c is HTMLElement => Boolean(c)) };
    };
    const onKey = () => {
      keyboard = true;
    };
    const onPointer = () => {
      keyboard = false;
    };
    const rescue = () => {
      if (!last || last.el.isConnected) return;
      const active = document.activeElement;
      if (active && active !== document.body) {
        last = null;
        return;
      }
      const card = last.around.find((c) => c.isConnected);
      const target = (card && focusTarget(card)) ?? root.querySelector<HTMLElement>('[data-focus-fallback]');
      last = null;
      // Bấm chuột thì không cuộn trang theo focus; dùng bàn phím thì cuộn để thấy chỗ focus
      target?.focus({ preventScroll: !keyboard });
    };
    const observer = new MutationObserver(rescue);
    observer.observe(root, { childList: true, subtree: true });
    root.addEventListener('focusin', remember);
    root.addEventListener('click', remember, true);
    root.addEventListener('keydown', onKey, true);
    root.addEventListener('pointerdown', onPointer, true);
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', remember);
      root.removeEventListener('click', remember, true);
      root.removeEventListener('keydown', onKey, true);
      root.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);
}
