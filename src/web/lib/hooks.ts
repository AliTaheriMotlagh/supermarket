// Data hooks over the API: cached reads, writes that refresh what they affect, and form state that
// shows the server's field errors next to the right inputs.

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import type { Settings } from '#contracts/settings.ts';
import { useFeedback } from '#ui/index.ts';
import { api, type Query, RequestError } from './api.ts';

/** GET `path` (null = not yet). Keeps the previous result on screen while a new query loads. */
export function useApi<T>(
  path: string | null,
  query?: Query,
  opts: { refetchInterval?: number; staleTime?: number } = {},
) {
  return useQuery({
    queryKey: [path, query ?? {}],
    queryFn: () => api.get<T>(path!, query),
    enabled: path !== null,
    placeholderData: keepPreviousData,
    ...opts,
  });
}

export const useSettings = () => useApi<Settings>('/settings', undefined, { staleTime: 5 * 60_000 }).data;

/**
 * A write: shows the server's message on failure, a success toast, and refreshes every query on
 * screen (stock, balances and reports all move together after a document).
 */
export function useAction<I, O>(
  fn: (input: I) => Promise<O>,
  opts: {
    success?: string | ((out: O) => string);
    onSuccess?: (out: O, input: I) => void;
    onError?: (e: RequestError) => void;
  } = {},
) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (out, input) => {
      await qc.invalidateQueries();
      if (opts.success) toast(typeof opts.success === 'function' ? opts.success(out) : opts.success);
      opts.onSuccess?.(out, input);
    },
    onError: (e) => {
      const err = e instanceof RequestError ? e : new RequestError(0, 'INTERNAL', String(e));
      opts.onError?.(err);
      toast(err.message, 'error');
    },
  });
}

export function useForm<T extends object>(initial: T) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!((key as string) in e)) return e;
      const { [key as string]: _, ...rest } = e;
      return rest;
    });
  }, []);
  /** Pass to useAction's onError: field errors from the server land on their inputs. */
  const fail = useCallback((e: RequestError) => setErrors(e.fields), []);
  const reset = useCallback(
    (next?: T) => {
      setValues(next ?? initial);
      setErrors({});
    },
    [initial],
  );
  return { values, set, setValues, errors, setErrors, fail, reset };
}

/** List state kept in the URL-less component: search text, page and filters. */
export function useListState<F extends object>(filters: F) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [f, setF] = useState(filters);
  return {
    q,
    page,
    filters: f,
    setQ: (v: string) => {
      setQ(v);
      setPage(1);
    },
    setPage,
    setFilter: <K extends keyof F>(k: K, v: F[K]) => {
      setF((x) => ({ ...x, [k]: v }));
      setPage(1);
    },
    query: { q, page, pageSize: 50, ...f } as Query,
  };
}
