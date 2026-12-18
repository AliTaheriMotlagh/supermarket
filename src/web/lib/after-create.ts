// Where a new person, product or document leaves the user once it is saved: back to its list (the
// default), on the new record, or on an empty form for the next one. Each user picks it for
// themselves (Settings › my preferences); a «ذخیره و بعدی» button asks for the empty form once.

import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { AfterCreate, Preferences } from '#contracts/preferences.ts';
import { useFeedback } from '#ui/index.ts';
import { useApi } from './hooks.ts';

export const PREFERENCES = '/auth/preferences';

export function useWorkPreferences() {
  return useApi<Preferences>(PREFERENCES, undefined, { staleTime: Number.POSITIVE_INFINITY }).data?.work;
}

export type Created = {
  /** «شخص», «کالا», «سند»: said when the record has no name. */
  noun: string;
  name?: string;
  list: string;
  /** The new record's own page. */
  open: string;
};

export function useAfterCreate() {
  const nav = useNavigate();
  const here = useLocation();
  const { toast } = useFeedback();
  const how = useWorkPreferences()?.afterCreate ?? 'list';
  return useCallback(
    (done: Created, override?: AfterCreate) => {
      const go = override ?? how;
      const what = done.name ? `«${done.name}»` : done.noun;
      const open = { label: 'باز کردن', onClick: () => nav(done.open) };
      if (go === 'open') {
        nav(done.open, { replace: true });
        toast(`${what} ثبت شد`);
      } else if (go === 'new') {
        // The same form again, from scratch: the page keys its editor on this fresh state.
        nav(`${here.pathname}${here.search}`, { replace: true, state: { fresh: Date.now() } });
        toast(`${what} ثبت شد؛ بعدی را وارد کنید`, 'success', { action: open });
      } else {
        nav(done.list, { replace: true });
        toast(`${what} ثبت شد`, 'success', { action: open });
      }
    },
    [how, nav, here.pathname, here.search, toast],
  );
}

/** A key for a «new» editor that changes when the same form is asked for again. */
export function useFreshKey(): string {
  const state = useLocation().state as { fresh?: number } | null;
  return `new-${state?.fresh ?? 0}`;
}
