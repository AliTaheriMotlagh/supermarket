// Widgets glide to their new places when the order or a size changes (while dragging, after a key
// move, an added or removed widget), instead of jumping: each is drawn where it was, then eased to
// where it is now (the FLIP technique). Nothing moves for people who ask for less motion.

import { type RefObject, useLayoutEffect, useRef } from 'react';

const DURATION = 220;

export function useFlip(container: RefObject<HTMLElement | null>, selector = '[data-widget-id]') {
  const last = useRef(new Map<string, { left: number; top: number }>());
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Places relative to the grid, so scrolling the page between two draws moves nothing.
    const origin = el.getBoundingClientRect();
    const now = new Map<string, { left: number; top: number }>();
    for (const node of el.querySelectorAll<HTMLElement>(selector)) {
      const id = node.dataset.widgetId ?? '';
      // Measure where it really is, without a glide still under way.
      const moving = node.style.transform;
      node.style.transform = '';
      const box = node.getBoundingClientRect();
      const rect = { left: box.left - origin.left, top: box.top - origin.top };
      now.set(id, rect);
      const before = last.current.get(id);
      if (still || !before || node.dataset.dragging === 'true') continue;
      const dx = before.left - rect.left;
      const dy = before.top - rect.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
        node.style.transform = moving;
        continue;
      }
      node.style.transition = 'none';
      node.style.transform = `translate(${dx}px, ${dy}px)`;
      requestAnimationFrame(() => {
        node.style.transition = `transform ${DURATION}ms cubic-bezier(0.2, 0, 0, 1)`;
        node.style.transform = '';
      });
    }
    last.current = now;
  });
}
