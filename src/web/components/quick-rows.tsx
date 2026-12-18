// Several people or products at once, typed row after row like a sheet: Enter goes down a row (a new
// one at the end), ↑↓ move between rows, and a block copied from Excel pastes into many rows and
// columns. Saving checks every row first and writes nothing while any has a problem.

import { useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, useRef, useState } from 'react';
import { Alert, Button, Dialog, fa, IconButton, useFeedback } from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { parseNumber } from '../lib/table-file.ts';
import type { ImportResult } from './import-wizard.tsx';

export type QuickColumn = {
  key: string;
  label: string;
  /** `toman`: an amount in Toman, sent in Rial; `ltr`: digits and codes. */
  kind?: 'text' | 'ltr' | 'toman';
  required?: boolean;
  /** A Tailwind width for the column. */
  width?: string;
};

type Row = Record<string, string>;
const blank = (columns: QuickColumn[]): Row => Object.fromEntries(columns.map((c) => [c.key, '']));
const filled = (r: Row) => Object.values(r).some((v) => v.trim());

/** A row as the import endpoint takes it, or the problem with it. */
export function rowBody(columns: QuickColumn[], r: Row, n: number): Record<string, unknown> | string {
  const out: Record<string, unknown> = { row: n };
  for (const c of columns) {
    const v = r[c.key]!.trim();
    if (!v) {
      if (c.required) return `${c.label} خالی است`;
      continue;
    }
    if (c.kind === 'toman') {
      const x = parseNumber(v);
      if (x === null || x < 0) return `${c.label} «${v}» عدد نیست`;
      out[c.key] = Math.round(x * 10);
    } else out[c.key] = v;
  }
  return out;
}

export function QuickRows({
  open,
  onClose,
  title,
  noun,
  columns,
  endpoint,
  body,
  options,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** «شخص», «کالا». */
  noun: string;
  columns: QuickColumn[];
  endpoint: string;
  /** More of the request (roles of every row…). */
  body?: Record<string, unknown>;
  /** Choices above the rows. */
  options?: ReactNode;
}) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const [rows, setRows] = useState<Row[]>(() => [blank(columns), blank(columns), blank(columns)]);
  const [problems, setProblems] = useState<Record<number, string>>({});
  const [updates, setUpdates] = useState(0);
  const [busy, setBusy] = useState(false);
  const grid = useRef<HTMLTableSectionElement>(null);
  const count = rows.filter(filled).length;

  const focus = (row: number, col: number) =>
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLInputElement>(`[data-cell="${row}-${col}"]`)?.focus(),
    );
  const set = (i: number, key: string, v: string) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [key]: v } : r)));
    setUpdates(0);
    if (problems[i + 1]) setProblems(({ [i + 1]: _, ...rest }) => rest);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>, i: number, col: number) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (i === rows.length - 1) setRows((rs) => [...rs, blank(columns)]);
      focus(i + 1, col);
    } else if (e.key === 'ArrowDown' && i < rows.length - 1) {
      e.preventDefault();
      focus(i + 1, col);
    } else if (e.key === 'ArrowUp' && i > 0) {
      e.preventDefault();
      focus(i - 1, col);
    }
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, i: number, col: number) => {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const block = text
      .replace(/\r/g, '')
      .split('\n')
      .filter((l, k, all) => l || k < all.length - 1)
      .map((l) => l.split('\t'));
    setRows((rs) => {
      const next = [...rs];
      block.forEach((cells, k) => {
        const r = { ...(next[i + k] ?? blank(columns)) };
        cells.forEach((v, c) => {
          const column = columns[col + c];
          if (column) r[column.key] = v.trim();
        });
        next[i + k] = r;
      });
      return next;
    });
    setUpdates(0);
  };

  const save = async () => {
    const list: Record<string, unknown>[] = [];
    const bad: Record<number, string> = {};
    rows.forEach((r, i) => {
      if (!filled(r)) return;
      const b = rowBody(columns, r, i + 1);
      if (typeof b === 'string') bad[i + 1] = b;
      else list.push(b);
    });
    setProblems(bad);
    if (Object.keys(bad).length) return;
    if (!list.length) {
      toast(`دست‌کم یک ${noun} بنویسید`, 'warn');
      return;
    }
    setBusy(true);
    try {
      // A check that writes nothing: a row that would change a record already there is asked about.
      if (!updates) {
        const check = await api.post<ImportResult>(endpoint, { ...body, rows: list, dryRun: true });
        if (check.errors.length) {
          setProblems(Object.fromEntries(check.errors.map((x) => [x.row, x.message])));
          return;
        }
        if (check.updated) {
          setUpdates(check.updated);
          return;
        }
      }
      const done = await api.post<ImportResult>(endpoint, { ...body, rows: list });
      if (done.errors.length) {
        setProblems(Object.fromEntries(done.errors.map((x) => [x.row, x.message])));
        return;
      }
      await qc.invalidateQueries();
      const parts = [
        done.created && `${fa(done.created)} ${noun} تازه ثبت شد`,
        done.updated && `${fa(done.updated)} ${noun} به‌روز شد`,
      ].filter(Boolean);
      toast(parts.join(' و '));
      setRows([blank(columns), blank(columns), blank(columns)]);
      setUpdates(0);
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const bad = Object.keys(problems).length;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      busy={busy}
      size="xl"
      title={title}
      description="هر ردیف یک مورد. Enter ردیف بعدی را باز می‌کند؛ از اکسل هم می‌توانید چند ردیف را یک‌جا بچسبانید."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            انصراف
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {updates ? `ثبت، با به‌روز کردن ${fa(updates)} مورد` : `ثبت ${count ? fa(count) : ''} ${noun}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {options}
        {bad > 0 && (
          <Alert tone="bad">{fa(bad)} ردیف ایراد دارد؛ چیزی ثبت نشد. ردیف‌های مشخص‌شده را درست کنید.</Alert>
        )}
        {updates > 0 && (
          <Alert tone="warn">
            کد یا بارکد {fa(updates)} ردیف از قبل هست؛ با ثبت، همان‌ها به‌روز می‌شوند. اگر نمی‌خواهید، کدشان را
            عوض یا خالی کنید.
          </Alert>
        )}
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-surface-2">
              <tr>
                <th scope="col" className="w-10 px-2 py-2 text-xs font-semibold text-ink-3">
                  #
                </th>
                {columns.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={`px-2 py-2 text-start text-xs font-semibold whitespace-nowrap text-ink-2 ${c.width ?? ''}`}
                  >
                    {c.label}
                    {c.required && <span className="text-bad-ink"> *</span>}
                  </th>
                ))}
                <th scope="col" className="w-10">
                  <span className="sr-only">حذف</span>
                </th>
              </tr>
            </thead>
            <tbody ref={grid}>
              {rows.map((r, i) => {
                const problem = problems[i + 1];
                return (
                  <tr key={i} className="animate-rise-in border-t border-line align-top">
                    <td className="px-2 py-2.5 text-center text-xs text-ink-3 num">{fa(i + 1)}</td>
                    {columns.map((c, col) => (
                      <td key={c.key} className="p-1">
                        <input
                          data-cell={`${i}-${col}`}
                          aria-label={`${c.label}، ردیف ${fa(i + 1)}`}
                          aria-invalid={problem ? true : undefined}
                          aria-describedby={problem ? `quick-problem-${i}` : undefined}
                          dir={c.kind && c.kind !== 'text' ? 'ltr' : undefined}
                          inputMode={c.kind === 'toman' ? 'decimal' : undefined}
                          className="input h-9 w-full min-w-24"
                          value={r[c.key]}
                          onChange={(e) => set(i, c.key, e.target.value)}
                          onKeyDown={(e) => onKey(e, i, col)}
                          onPaste={(e) => onPaste(e, i, col)}
                        />
                        {problem && col === 0 && (
                          <p id={`quick-problem-${i}`} className="mt-1 text-xs text-bad-ink">
                            {problem}
                          </p>
                        )}
                      </td>
                    ))}
                    <td className="p-1">
                      <IconButton
                        label={`حذف ردیف ${fa(i + 1)}`}
                        disabled={rows.length === 1}
                        onClick={() => {
                          setRows((rs) => rs.filter((_, j) => j !== i));
                          setProblems({});
                          setUpdates(0);
                        }}
                      >
                        <X className="size-4" />
                      </IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div>
          <Button
            variant="ghost"
            size="sm"
            icon={<Plus />}
            onClick={() => {
              setRows((rs) => [...rs, blank(columns)]);
              focus(rows.length, 0);
            }}
          >
            ردیف دیگر
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
