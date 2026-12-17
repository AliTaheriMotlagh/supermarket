// Bringing records in from a file another program saved, in three steps: the file, which column is
// which (guessed from headings, then from what the cells hold; the user corrects any guess), and a
// check that writes nothing before the real import. Products and parties use it.
import { CircleCheck, FileSpreadsheet, TriangleAlert, Upload } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { searchKey, toEnDigits } from '#iran/text.ts';
import {
  Button,
  Card,
  Checkbox,
  type Column,
  cx,
  DataTable,
  Field,
  fa,
  PageHeader,
  Select,
  useFeedback,
} from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { downloadCsv } from '../lib/csv.ts';
import { takeFile } from '../lib/handoff.ts';
import { ENCODINGS, parseNumber, parseYesNo, readTableFile, type TextEncoding } from '../lib/table-file.ts';
import { BackLink } from './page.tsx';

/** text: as is · money: an amount ≥ 0 · signed: an amount that may be negative · qty: a quantity
 *  (thousandths) · yesno · kind: person or company. */
export type FieldKind = 'text' | 'money' | 'signed' | 'qty' | 'yesno' | 'kind';
export type ImportField = {
  key: string;
  label: string;
  kind: FieldKind;
  /** Headings other programs give this column. */
  names: string[];
  /** A column without a usable heading is this field when most of its cells look like this. */
  looksLike?: RegExp;
  hint?: string;
};
export type ImportRow = { row: number } & Record<string, unknown>;
export type ImportResult = { created: number; updated: number; errors: { row: number; message: string }[] };

const key = (s: string) => searchKey(s).replace(/[\s‌_\-.:()/]+/g, '');

/** For each field the column whose heading matches (exactly, then partly), then by its cells. */
export function guessColumns(
  fields: ImportField[],
  headers: string[],
  body: string[][],
): Record<string, number> {
  const out: Record<string, number> = {};
  const used = new Set<number>();
  const keys = headers.map(key);
  for (const exact of [true, false])
    for (const f of fields) {
      if (out[f.key] !== undefined) continue;
      for (const name of f.names.map(key)) {
        const i = keys.findIndex((h, j) => !used.has(j) && h && (exact ? h === name : h.includes(name)));
        if (i >= 0) {
          out[f.key] = i;
          used.add(i);
          break;
        }
      }
    }
  const sample = body.slice(0, 30);
  for (const f of fields) {
    if (out[f.key] !== undefined || !f.looksLike) continue;
    // A file without a heading row has no headers: its width is that of its rows.
    const width = Math.max(headers.length, ...sample.map((r) => r.length));
    const i = Array.from({ length: width }).findIndex((_, j) => {
      if (used.has(j)) return false;
      const cells = sample.map((r) => toEnDigits(r[j] ?? '').replace(/[\s-]/g, '')).filter(Boolean);
      return cells.length > 0 && cells.filter((c) => f.looksLike!.test(c)).length >= cells.length * 0.8;
    });
    if (i >= 0) {
      out[f.key] = i;
      used.add(i);
    }
  }
  return out;
}

const KIND_WORDS = { company: /حقوقی|شرکت|company|legal/i, person: /حقیقی|شخص|person|individual/i };

/** A cell as the server takes it; a string is a problem to report. */
function convert(kind: FieldKind, raw: string, toman: boolean, label: string): unknown {
  if (kind === 'text') return raw;
  if (kind === 'yesno') return parseYesNo(raw) ?? undefined;
  if (kind === 'kind')
    return KIND_WORDS.company.test(raw) ? 'company' : KIND_WORDS.person.test(raw) ? 'person' : undefined;
  const n = parseNumber(raw);
  if (n === null || (n < 0 && kind !== 'signed')) return new Error(`${label} «${raw}» عدد نیست`);
  if (kind === 'qty') return Math.round(n * 1000);
  return Math.round(toman ? n * 10 : n);
}

export function ImportWizard<R extends ImportResult>({
  title,
  subtitle,
  back,
  fields,
  required,
  sample,
  endpoint,
  options,
  transform,
  body: extraBody,
  ready = true,
  preview,
  summary,
}: {
  title: string;
  subtitle: string;
  back: { to: string; label: string };
  fields: ImportField[];
  /** At least one of these must be matched to a column. */
  required: string[];
  sample: string[][];
  endpoint: string;
  /** More choices under the columns (roles, opening stock…); `mapped` says which fields have a column. */
  options?: (mapped: Record<string, number>) => ReactNode;
  /** Final touches to a row (e.g. drop a quantity that is not wanted). */
  transform?: (row: ImportRow, mapped: Record<string, number>) => ImportRow;
  /** More fields of each request. */
  body?: (mapped: Record<string, number>) => Record<string, unknown>;
  /** The options are complete. */
  ready?: boolean;
  preview: Column<ImportRow>[];
  /** What a finished or checked import means, in a sentence. */
  summary: (r: R) => string;
}) {
  const { toast } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [encoding, setEncoding] = useState<TextEncoding>('auto');
  const [table, setTable] = useState<{ rows: string[][]; encoding: string } | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<Record<string, number>>({});
  const [toman, setToman] = useState(true);
  const [busy, setBusy] = useState<'check' | 'import' | null>(null);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<(R & { done: boolean }) | null>(null);
  const hasMoney = fields.some((f) => f.kind === 'money' || f.kind === 'signed');

  const headers = useMemo(
    () => (table ? (hasHeader ? table.rows[0]! : table.rows[0]!.map((_, i) => `ستون ${fa(i + 1)}`)) : []),
    [table, hasHeader],
  );
  const body = useMemo(() => (table ? table.rows.slice(hasHeader ? 1 : 0) : []), [table, hasHeader]);
  const firstRow = hasHeader ? 2 : 1;

  const open = async (f: File, enc: TextEncoding = encoding) => {
    setResult(null);
    try {
      const t = await readTableFile(f, enc);
      if (!t.rows.length) throw new Error('فایل خالی است');
      setFile(f);
      setTable(t);
      setMap(guessColumns(fields, hasHeader ? t.rows[0]! : [], t.rows.slice(hasHeader ? 1 : 0)));
      // A file this app exported in Rial says so in its headings («قیمت فروش (ریال)»).
      if (hasHeader && t.rows[0]!.some((h) => /\(ریال\)/.test(h))) setToman(false);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  // A sheet sent from the file viewer («ورود کالا» there) opens here at once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival
  useEffect(() => {
    const handed = takeFile();
    if (handed) void open(handed);
  }, []);

  const { rows, problems } = useMemo(() => {
    const rows: ImportRow[] = [];
    const problems: { row: number; message: string }[] = [];
    body.forEach((cells, i) => {
      let row: ImportRow = { row: i + firstRow };
      for (const f of fields) {
        const col = map[f.key];
        const raw = col === undefined ? '' : (cells[col] ?? '');
        if (!raw) continue;
        const v = convert(f.kind, raw, toman, f.label);
        if (v instanceof Error) problems.push({ row: row.row, message: v.message });
        else if (v !== undefined) row[f.key] = v;
      }
      if (transform) row = transform(row, map);
      rows.push(row);
    });
    return { rows, problems };
  }, [body, map, toman, firstRow, fields, transform]);

  const send = async (dryRun: boolean) => {
    setBusy(dryRun ? 'check' : 'import');
    setProgress(0);
    let total: (R & { done: boolean }) | null = null;
    try {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const part = await api.post<R>(endpoint, {
          rows: rows.slice(i, i + CHUNK),
          dryRun,
          ...extraBody?.(map),
        });
        total = total ? merge(total, part) : { ...part, done: !dryRun };
        setProgress(Math.min(1, (i + CHUNK) / rows.length));
      }
      if (total) {
        total.errors = [...problems, ...total.errors].sort((a, b) => a.row - b.row);
        setResult(total);
        if (!dryRun) toast(summary(total));
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const matched = required.some((k) => map[k] !== undefined);
  return (
    <>
      <PageHeader
        back={<BackLink to={back.to}>{back.label}</BackLink>}
        title={title}
        subtitle={subtitle}
        actions={
          <Button variant="secondary" onClick={() => downloadCsv(`نمونه-${title}`, sample)}>
            فایل نمونه
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <Card title="۱. فایل">
          <input
            ref={input}
            type="file"
            hidden
            accept=".xlsx,.csv,.tsv,.txt,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void open(f);
            }}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) void open(f);
            }}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line-strong p-8 text-center transition-colors hover:border-primary hover:bg-primary-soft/40"
          >
            {file ? (
              <FileSpreadsheet className="size-8 text-primary" />
            ) : (
              <Upload className="size-8 text-ink-3" />
            )}
            <span className="font-medium">
              {file ? file.name : 'فایل را اینجا رها کنید یا برای انتخاب بزنید'}
            </span>
            <span className="text-sm text-ink-3">
              {table
                ? `${fa(body.length)} ردیف · ${table.encoding === 'xlsx' ? 'اکسل' : (ENCODINGS.find((e) => e.value === table.encoding)?.label ?? table.encoding)}`
                : 'اکسل (xlsx)، CSV یا متنی؛ با هر کدگذاری فارسی'}
            </span>
          </button>
          {table && (
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {table.encoding !== 'xlsx' && (
                <Field label="کدگذاری متن" hint="اگر نوشته‌ها درهم است، دیگری را امتحان کنید">
                  {(id) => (
                    <Select
                      id={id}
                      value={encoding}
                      onChange={(e) => {
                        const enc = e.target.value as TextEncoding;
                        setEncoding(enc);
                        if (file) void open(file, enc);
                      }}
                    >
                      {ENCODINGS.map((e) => (
                        <option key={e.value} value={e.value}>
                          {e.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
              {hasMoney && (
                <Field label="مبلغ‌های فایل">
                  {(id) => (
                    <Select
                      id={id}
                      value={toman ? 't' : 'r'}
                      onChange={(e) => setToman(e.target.value === 't')}
                    >
                      <option value="t">به تومان</option>
                      <option value="r">به ریال</option>
                    </Select>
                  )}
                </Field>
              )}
              <div className="self-end pb-2">
                <Checkbox
                  label="ردیف اول عنوان ستون‌هاست"
                  checked={hasHeader}
                  onChange={(v) => {
                    setHasHeader(v);
                    setMap(guessColumns(fields, v ? table.rows[0]! : [], table.rows.slice(v ? 1 : 0)));
                  }}
                />
              </div>
            </div>
          )}
        </Card>

        {table && (
          <Card title="۲. هر ستون فایل چیست؟">
            <p className="mb-4 text-sm text-ink-2">
              از روی عنوان و محتوای ستون‌ها حدس زده شد. هر جا درست نیست، ستون درست را خودتان انتخاب کنید؛ زیر
              هر انتخاب، نمونه‌ای از همان ستون فایل دیده می‌شود. ستون‌هایی که انتخاب نشوند وارد نمی‌شوند.
            </p>
            <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
              {fields.map((f) => {
                const col = map[f.key];
                const example = col === undefined ? '' : (body.find((r) => r[col])?.[col] ?? '');
                const missing = !matched && required.includes(f.key);
                return (
                  <Field
                    key={f.key}
                    label={f.label}
                    required={required.length === 1 && required[0] === f.key}
                    error={missing ? 'ستون آن را انتخاب کنید' : undefined}
                    hint={col !== undefined ? (example ? `نمونه: ${example}` : 'این ستون خالی است') : f.hint}
                  >
                    {(id) => (
                      <Select
                        id={id}
                        invalid={missing}
                        value={col ?? ''}
                        onChange={(e) =>
                          setMap((m) => {
                            const next = { ...m };
                            if (e.target.value === '') delete next[f.key];
                            else next[f.key] = Number(e.target.value);
                            return next;
                          })
                        }
                      >
                        <option value="">— وارد نشود —</option>
                        {headers.map((h, i) => (
                          <option key={`${h}-${i}`} value={i}>
                            {h || `ستون ${fa(i + 1)}`}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                );
              })}
            </div>
            {options?.(map)}
          </Card>
        )}

        {table && matched && (
          <Card title="۳. پیش‌نمایش" padded={false}>
            <DataTable
              rows={rows.slice(0, 8)}
              rowKey={(r) => r.row}
              dense
              columns={[
                {
                  key: 'row',
                  header: 'ردیف',
                  cell: (r) => <span className="num text-ink-3">{fa(r.row)}</span>,
                },
                ...preview,
              ]}
            />
            {rows.length > 8 && (
              <p className="border-t border-line px-4 py-2 text-sm text-ink-3">
                و {fa(rows.length - 8)} ردیف دیگر…
              </p>
            )}
          </Card>
        )}

        {result && <ResultCard result={result} text={summary(result)} back={back} />}

        {table && matched && !result?.done && (
          <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
            {busy && (
              <progress className="h-2 w-40 accent-[var(--primary)]" value={progress} aria-label="پیشرفت" />
            )}
            <Button
              variant="secondary"
              loading={busy === 'check'}
              disabled={busy !== null || !ready}
              onClick={() => send(true)}
            >
              بررسی بدون ثبت
            </Button>
            <Button
              loading={busy === 'import'}
              disabled={busy !== null || !ready}
              icon={<Upload className="size-4.5" />}
              onClick={() => send(false)}
            >
              ورود {fa(rows.length)} ردیف
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

const CHUNK = 500;

/** Adds the counts of one more chunk's result. */
function merge<R extends ImportResult>(a: R & { done: boolean }, b: R): R & { done: boolean } {
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const prev = out[k];
    if (typeof v === 'number' && typeof prev === 'number') out[k] = prev + v;
    else if (Array.isArray(v) && Array.isArray(prev)) out[k] = [...prev, ...v];
    else if (v !== null && v !== undefined) out[k] = v;
  }
  return out as R & { done: boolean };
}

function ResultCard({
  result,
  text,
  back,
}: {
  result: ImportResult & { done: boolean };
  text: string;
  back: { to: string; label: string };
}) {
  const ok = result.errors.length === 0;
  // From the setup wizard: the way back to it. Only a path inside the app is followed.
  const next = useSearchParams()[0].get('next');
  const resume = next?.startsWith('/') && !next.startsWith('//') ? next : null;
  return (
    <Card>
      <div className="flex items-start gap-3">
        {ok ? (
          <CircleCheck className="mt-0.5 size-6 shrink-0 text-good" />
        ) : (
          <TriangleAlert className="mt-0.5 size-6 shrink-0 text-warn" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {result.done ? 'ورود انجام شد: ' : 'نتیجه بررسی (هنوز چیزی ثبت نشده): '}
            {text}
            {result.errors.length > 0 &&
              `، ${fa(result.errors.length)} ردیف با خطا${result.done ? ' (وارد نشد)' : ''}`}
          </p>
          {result.errors.length > 0 && (
            <ul className="mt-2 max-h-64 overflow-y-auto rounded-lg bg-surface-2 p-2 text-sm">
              {result.errors.slice(0, 200).map((e, i) => (
                <li key={`${e.row}-${i}`} className={cx('flex gap-3 px-2 py-1')}>
                  <span className="num w-16 shrink-0 text-ink-3">ردیف {fa(e.row)}</span>
                  <span className="text-bad-ink">{e.message}</span>
                </li>
              ))}
            </ul>
          )}
          {result.done && (
            <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
              {resume && (
                <Link
                  to={resume}
                  className="inline-flex min-h-10 items-center rounded-lg bg-primary px-3.5 font-medium text-primary-ink hover:bg-primary-hover"
                >
                  ادامه راه‌اندازی
                </Link>
              )}
              <Link to={back.to} className="text-primary hover:underline">
                دیدن {back.label}
              </Link>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
