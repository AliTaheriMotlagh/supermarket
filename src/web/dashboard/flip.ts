// Widgets glide to their new places when the order or a size changes (while dragging, after a key
// move, an added or removed widget), instead of jumping: each is drawn where it was, then eased to
// where it is now (the FLIP technique). Nothing moves for people who ask for less motion.
//
// Smooth on slow machines too: it measures only when the layout has changed (not on every draw), it
// animates the compositor's `transform` with the Web Animations API (no style left behind that would
// slow a later move), and it leaves the widget being dragged to the pointer.

import { type RefObject, useLayoutEffect, useRef } from 'react';

const DURATION = 220;
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/** `layout` names the order and sizes; the widgets glide each time it changes. */
export function useFlip(
  container: RefObject<HTMLElement | null>,
  layout: string,
  selector = '[data-widget-id]',
) {
  const last = useRef(new Map<string, { left: number; top: number }>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: measures only when the layout changes
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Places relative to the grid, so scrolling the page between two draws moves nothing.
    const origin = el.getBoundingClientRect();
    const now = new Map<string, { left: number; top: number }>();
    const glides: [HTMLElement, number, number][] = [];
    for (const node of el.querySelectorAll<HTMLElement>(selector)) {
      const id = node.dataset.widgetId ?? '';
      const dragged = node.dataset.dragging !== undefined;
      // Where it really is: without the pointer's offset or a glide still under way.
      for (const a of node.getAnimations?.() ?? []) a.cancel();
      const held = node.style.transform;
      if (dragged) node.style.transform = '';
      const box = node.getBoundingClientRect();
      if (dragged) node.style.transform = held;
      const rect = { left: box.left - origin.left, top: box.top - origin.top };
      now.set(id, rect);
      const before = last.current.get(id);
      if (still || dragged || !before) continue;
      const dx = before.left - rect.left;
      const dy = before.top - rect.top;
      if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) glides.push([node, dx, dy]);
    }
    // All reads first, then all writes: one layout for the whole grid.
    for (const [node, dx, dy] of glides)
      node.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: DURATION,
        easing: EASE,
      });
    last.current = now;
  }, [layout]);
}
