// Reordering widgets by hand. With a mouse, finger or pen: press the handle and drag; the others make
// room as the pointer passes over them. With keys: focus the handle, Space (or Enter) picks the widget
// up, the arrow keys move it (right is earlier, as Persian reads), Space drops it and Esc puts it back.
// A live region says what happened, for screen readers.

import { type KeyboardEvent, type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { fa } from '#ui/index.ts';
import { dropTarget, move } from './layout.ts';

export type Sortable = {
  /** The order to draw: the user's, or the one being dragged into. */
  order: string[];
  /** The widget being moved, by pointer or keys. */
  active: string | null;
  message: string;
  handle: (
    id: string,
    title: string,
  ) => {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
    'aria-pressed': boolean;
    'data-handle': string;
  };
};

export function useSortable(
  ids: string[],
  onCommit: (ids: string[]) => void,
  container: RefObject<HTMLElement | null>,
): Sortable {
  const [live, setLive] = useState<string[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const liveRef = useRef<string[] | null>(null);
  const keyboard = useRef(false);
  const order = live ?? ids;

  const update = (next: string[] | null) => {
    liveRef.current = next;
    setLive(next);
  };
  const finish = (commit: boolean) => {
    const final = liveRef.current;
    update(null);
    setActive(null);
    keyboard.current = false;
    if (commit && final && final.join() !== ids.join()) onCommit(final);
  };

  // Keys move the widget in the page, which can take the focus away from its handle: give it back.
  useEffect(() => {
    if (!active || !keyboard.current) return;
    document.querySelector<HTMLElement>(`[data-handle="${CSS.escape(active)}"]`)?.focus();
  });

  const onPointerDown = (id: string, title: string) => (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    update(ids);
    setActive(id);
    setMessage(`${title} برداشته شد`);
    let lastOver: string | null = null;
    const moveTo = (ev: globalThis.PointerEvent) => {
      const el = container.current;
      const now = liveRef.current;
      if (!el || !now) return;
      const boxes = [...el.querySelectorAll<HTMLElement>('[data-widget-id]')].map((n) => {
        const r = n.getBoundingClientRect();
        return { id: n.dataset.widgetId!, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      });
      const target = dropTarget(boxes, id, ev.clientX, ev.clientY);
      const over = target === null ? null : boxes[target]!.id;
      // Swap once per widget passed over, so two widgets of different sizes do not flip back and forth.
      if (over && over !== lastOver) {
        update(move(now, now.indexOf(id), now.indexOf(over)));
      }
      lastOver = over;
      // Near the top or bottom of the window, scroll to reach widgets out of view.
      if (ev.clientY < 72) window.scrollBy(0, -14);
      else if (ev.clientY > window.innerHeight - 72) window.scrollBy(0, 14);
    };
    const end = (commit: boolean) => () => {
      window.removeEventListener('pointermove', moveTo);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      const final = liveRef.current;
      finish(commit);
      if (final)
        setMessage(commit ? `${title} در جای ${fa(final.indexOf(id) + 1)} گذاشته شد` : 'جابه‌جایی لغو شد');
    };
    const up = end(true);
    const cancel = end(false);
    window.addEventListener('pointermove', moveTo);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  const onKeyDown = (id: string, title: string) => (e: KeyboardEvent<HTMLElement>) => {
    const grabbed = active === id && keyboard.current;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!grabbed) {
        keyboard.current = true;
        update(ids);
        setActive(id);
        setMessage(
          `${title} برداشته شد، جای ${fa(ids.indexOf(id) + 1)} از ${fa(ids.length)}. با کلیدهای جهت جابه‌جا کنید، با فاصله رها کنید و با Esc لغو کنید.`,
        );
      } else {
        const at = (liveRef.current ?? ids).indexOf(id);
        finish(true);
        setMessage(`${title} در جای ${fa(at + 1)} گذاشته شد`);
      }
      return;
    }
    if (!grabbed) return;
    const now = liveRef.current ?? ids;
    const at = now.indexOf(id);
    const to =
      e.key === 'ArrowUp' || e.key === 'ArrowRight'
        ? at - 1
        : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
          ? at + 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? now.length - 1
              : null;
    if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
      setMessage('جابه‌جایی لغو شد');
      return;
    }
    if (to === null) return;
    e.preventDefault();
    const next = move(now, at, to);
    update(next);
    setMessage(`جای ${fa(next.indexOf(id) + 1)} از ${fa(next.length)}`);
  };

  return {
    order,
    active,
    message,
    handle: (id, title) => ({
      onPointerDown: onPointerDown(id, title),
      onKeyDown: onKeyDown(id, title),
      'aria-pressed': active === id,
      'data-handle': id,
    }),
  };
}
