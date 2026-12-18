// The user's own reports («گزارش‌های من») and the columns they hid in each report's table, kept with
// their preferences on the server. Changes show at once and are taken back if the server refuses.

import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { Preferences, ReportPreferences } from '#contracts/preferences.ts';
import { useFeedback } from '#ui/index.ts';
import { PREFERENCES } from './after-create.ts';
import { api } from './api.ts';
import { useApi } from './hooks.ts';

const EMPTY: ReportPreferences = { saved: [], hidden: {} };

export function useReportPrefs() {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const prefs =
    useApi<Preferences>(PREFERENCES, undefined, { staleTime: Number.POSITIVE_INFINITY }).data?.reports ??
    EMPTY;
  const save = useCallback(
    async (patch: Partial<ReportPreferences>, done?: string) => {
      const key = [PREFERENCES, {}];
      const before = qc.getQueryData<Preferences>(key);
      qc.setQueryData<Preferences>(key, (p) => ({ ...p, reports: { ...EMPTY, ...p?.reports, ...patch } }));
      try {
        await api.put(PREFERENCES, { reports: patch });
        if (done) toast(done);
        return true;
      } catch (e) {
        qc.setQueryData(key, before);
        toast((e as Error).message, 'error');
        return false;
      }
    },
    [qc, toast],
  );
  return { ...prefs, save };
}

/** The columns of a report's table that this user shows, and a way to change them. */
export function useShownColumns<C extends { key: string }>(report: string, columns: C[]) {
  const { hidden, save } = useReportPrefs();
  const off = new Set(hidden[report] ?? []);
  return {
    shown: columns.filter((c) => !off.has(c.key)),
    hidden: off,
    setHidden: (keys: string[]) => void save({ hidden: { ...hidden, [report]: keys } }),
  };
}
