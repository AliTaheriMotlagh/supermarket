// Reordering widgets by hand. With a mouse or pen: press anywhere on a widget (not on its buttons or
// fields) and drag; with a finger, the handle in «چیدمان». The widget follows the pointer and the others
// glide out of its way as it passes over them. With keys: focus the handle, Space (or Enter) picks the widget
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
  /** On a widget itself: a mouse or pen drag that starts there moves it (a click stays a click). */
  card: (id: string, title: string) => { onPointerDown: (e: PointerEvent<HTMLElement>) => void };
};

/** Pixels a pointer moves before a press on a widget becomes a drag, so a click still clicks. */
const DRAG_AFTER = 6;
/** What a press on a widget leaves alone: its buttons, links, fields and choices. */
const INTERACTIVE =
  'button, a, input, select, textarea, label, [role="tab"], [role="radio"], [role="switch"], [contenteditable]';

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
  const releaseHold = useRef<(() => void) | null>(null);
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

  /**
   * Starts following the pointer. The widget is moved in the DOM as the order changes, so where it is
   * drawn is worked out again on every move from where the pointer took hold of it.
   */
  const startDrag = (id: string, title: string, startX: number, startY: number, pointerId: number) => {
    const el = container.current;
    const node = el?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`);
    if (!el || !node) return;
    const start = node.getBoundingClientRect();
    const grabX = startX - start.left;
    const grabY = startY - start.top;
    update(ids);
    setActive(id);
    setMessage(`${title} برداشته شد`);
    document.documentElement.classList.add('dragging-widget');
    let lastOver: string | null = null;
    let x = startX;
    let y = startY;
    // How far the widget is drawn from its own place, so that place can still be found while it follows.
    let shiftX = 0;
    let shiftY = 0;
    const follow = () => {
      const now = el.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`);
      if (!now) return;
      now.style.transform = '';
      const at = now.getBoundingClientRect();
      shiftX = x - grabX - at.left;
      shiftY = y - grabY - at.top;
      now.style.transform = `translate(${shiftX}px, ${shiftY}px)`;
    };
    const moveTo = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      x = ev.clientX;
      y = ev.clientY;
      const now = liveRef.current;
      if (!now) return;
      // Every widget's place, the dragged one's too: while the pointer is still over its own place
      // (a short move, or the gap beside it) nothing moves.
      const boxes = [...el.querySelectorAll<HTMLElement>('[data-widget-id]')].map((n) => {
        const r = n.getBoundingClientRect();
        const sx = n.dataset.widgetId === id ? shiftX : 0;
        const sy = n.dataset.widgetId === id ? shiftY : 0;
        return {
          id: n.dataset.widgetId!,
          left: r.left - sx,
          top: r.top - sy,
          right: r.right - sx,
          bottom: r.bottom - sy,
        };
      });
      const target = dropTarget(boxes, id, x, y);
      const over = target === null ? null : boxes[target]!.id;
      // Swap once per widget passed over, so two widgets of different sizes do not flip back and forth.
      if (over && over !== lastOver) update(move(now, now.indexOf(id), now.indexOf(over)));
      lastOver = over;
      // The order has changed the page: place the widget under the pointer once React has drawn it.
      requestAnimationFrame(follow);
      follow();
      // Near the top or bottom of the window, scroll to reach widgets out of view.
      if (y < 72) window.scrollBy(0, -14);
      else if (y > window.innerHeight - 72) window.scrollBy(0, 14);
    };
    const end = (commit: boolean) => (ev: globalThis.PointerEvent | globalThis.KeyboardEvent) => {
      if ('pointerId' in ev && ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', moveTo);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', onEscape);
      document.documentElement.classList.remove('dragging-widget');
      releaseHold.current?.();
      releaseHold.current = null;
      const final = liveRef.current;
      finish(commit);
      // Settle into its place: from where it was let go to where it now belongs.
      requestAnimationFrame(() => {
        const now = el.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`);
        if (!now) return;
        const from = now.style.transform;
        now.style.transform = '';
        if (
          from &&
          typeof now.animate === 'function' &&
          !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        )
          now.animate([{ transform: from }, { transform: 'none' }], {
            duration: 200,
            easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
          });
      });
      if (final)
        setMessage(commit ? `${title} در جای ${fa(final.indexOf(id) + 1)} گذاشته شد` : 'جابه‌جایی لغو شد');
    };
    const up = end(true);
    const cancel = end(false);
    const onEscape = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      cancel(ev);
    };
    window.addEventListener('pointermove', moveTo);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', onEscape);
  };

  /** The handle: a press picks the widget up at once (it is what a finger uses). */
  const onPointerDown = (id: string, title: string) => (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    startDrag(id, title, e.clientX, e.clientY, e.pointerId);
  };

  /** The widget itself: a mouse or pen press becomes a drag once it has moved a few pixels. */
  const onCardPointerDown = (id: string, title: string) => (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0 || active) return;
    if ((e.target as Element).closest(INTERACTIVE)) return;
    const pointerId = e.pointerId;
    const x0 = e.clientX;
    const y0 = e.clientY;
    // A press that moves would otherwise select the widget's text, and the browser then drags that
    // text itself and cancels the pointer: no selection and no native drag while the button is down.
    const hold = (ev: Event) => ev.preventDefault();
    const watch = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_AFTER) return;
      stop(false);
      window.getSelection()?.removeAllRanges();
      startDrag(id, title, x0, y0, pointerId);
    };
    const stop = (release = true) => {
      window.removeEventListener('pointermove', watch);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (release) {
        document.removeEventListener('selectstart', hold);
        document.removeEventListener('dragstart', hold);
      }
    };
    const up = () => stop();
    window.addEventListener('pointermove', watch);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    document.addEventListener('selectstart', hold);
    document.addEventListener('dragstart', hold);
    // Released with the drag (startDrag's end), or here when the press never became one.
    releaseHold.current = () => {
      document.removeEventListener('selectstart', hold);
      document.removeEventListener('dragstart', hold);
    };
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
    card: (id, title) => ({ onPointerDown: onCardPointerDown(id, title) }),
  };
}
