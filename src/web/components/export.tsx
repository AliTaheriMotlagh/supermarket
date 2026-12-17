// «خروجی اکسل» on every list and report: a button that opens a short dialog (which columns, in what
// order, Toman or Rial, Jalali or Gregorian dates, a totals row) and sends the list on: an Excel or
// CSV file, the print dialog (which also saves a PDF), or the file viewer, for a computer without
// Excel. The choices stay with the list in this browser for next time.

import { ArrowDown, ArrowUp, Download, Eye, Printer } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  Checkbox,
  Dialog,
  Field,
  fa,
  IconButton,
  Segmented,
  Switch,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { api, type Query } from '../lib/api.ts';
import { isDesktop, printDocument } from '../lib/desktop.ts';
import {
  arrange,
  download,
  type ExportColumn,
  type ExportPrefs,
  exportFile,
  fileName,
  loadPrefs,
  printTable,
  savePrefs,
  viewBook,
} from '../lib/export.ts';
import { handOff } from '../lib/handoff.ts';
import { orientationFor, saveTableJob } from '../lib/print-job.ts';

export type { ExportColumn } from '../lib/export.ts';

/** Every row of a paged list as filtered on screen, 500 at a time. */
export async function allPages<T>(path: string, query: Query): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const part = await api.get<{ rows: T[]; total: number }>(path, { ...query, page, pageSize: 500 });
    all.push(...part.rows);
    if (part.rows.length < 500 || all.length >= part.total) return all;
  }
}

export function ExportButton<T>({
  name,
  columns,
  rows,
  label = 'خروجی اکسل',
  variant = 'secondary',
  defaults,
}: {
  /** The list's name: the file is named after it and the choices are kept under it. */
  name: string;
  columns: ExportColumn<T>[];
  /** The rows on screen, or a way to fetch them all (every page of a long list). */
  rows: T[] | (() => Promise<T[]>);
  label?: string;
  variant?: 'secondary' | 'ghost' | 'soft';
  /** First-time choices for this list, e.g. no totals row on a list meant to come back in. */
  defaults?: Partial<Pick<ExportPrefs, 'money' | 'dates' | 'totals' | 'format'>>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} icon={<Download className="size-4" />} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <ExportDialog
          name={name}
          columns={columns}
          rows={rows}
          defaults={defaults}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ExportDialog<T>({
  name,
  columns,
  rows,
  defaults,
  onClose,
}: {
  name: string;
  columns: ExportColumn<T>[];
  rows: T[] | (() => Promise<T[]>);
  defaults?: Partial<Pick<ExportPrefs, 'money' | 'dates' | 'totals' | 'format'>>;
  onClose: () => void;
}) {
  const { toast } = useFeedback();
  const navigate = useNavigate();
  const [prefs, setPrefs] = useState<ExportPrefs>(() => loadPrefs(name, columns, defaults));
  const [file, setFile] = useState(() => fileName(name));
  const [busy, setBusy] = useState(false);
  const list = arrange(columns, prefs);
  const kinds = new Set(columns.map((c) => c.kind ?? 'text'));
  const chosen = list.filter((c) => c.on).length;
  const toFile = prefs.format === 'xlsx' || prefs.format === 'csv';
  const set = (patch: Partial<ExportPrefs>) => setPrefs((p) => ({ ...p, ...patch }));
  const move = (key: string, by: -1 | 1) => {
    const keys = list.map((c) => c.column.key);
    const i = keys.indexOf(key);
    const j = i + by;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j]!, keys[i]!];
    set({ order: keys });
    // Keep the focus on the same column's button as it moves.
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-export-move="${key}:${by}"]`)?.focus(),
    );
  };
  const toggle = (key: string, on: boolean) =>
    set({ off: on ? prefs.off.filter((k) => k !== key) : [...prefs.off, key] });

  const run = async () => {
    setBusy(true);
    try {
      const data = typeof rows === 'function' ? await rows() : rows;
      savePrefs(name, prefs);
      if (prefs.format === 'print') {
        saveTableJob(printTable(name, columns, data, prefs));
        printDocument('/print/table');
      } else if (prefs.format === 'view') {
        handOff({ to: 'viewer', book: viewBook(name, columns, data, prefs) });
        onClose();
        navigate('/files');
        return;
      } else {
        const out = await exportFile(file.trim() || fileName(name), columns, data, prefs);
        download(out);
        toast(
          isDesktop()
            ? `«${out.name}» با ${fa(data.length)} ردیف در پوشه Downloads ذخیره شد`
            : `فایل با ${fa(data.length)} ردیف آماده شد`,
        );
      }
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      title="خروجی اکسل"
      description={
        Array.isArray(rows)
          ? `${fa(rows.length)} ردیف، همان‌طور که روی صفحه فیلتر شده`
          : 'همه ردیف‌ها، همان‌طور که روی صفحه فیلتر شده'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            انصراف
          </Button>
          <Button
            onClick={run}
            loading={busy}
            disabled={chosen === 0}
            icon={
              prefs.format === 'print' ? (
                <Printer className="size-4" />
              ) : prefs.format === 'view' ? (
                <Eye className="size-4" />
              ) : (
                <Download className="size-4" />
              )
            }
          >
            {prefs.format === 'print' ? 'چاپ' : prefs.format === 'view' ? 'نمایش' : 'دریافت فایل'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <section aria-labelledby="export-columns">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 id="export-columns" className="text-sm font-semibold">
              ستون‌ها{' '}
              <span className="font-normal text-ink-3">
                ({fa(chosen)} از {fa(list.length)})
              </span>
            </h3>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => set({ off: [] })}>
                همه
              </Button>
              <Button size="sm" variant="ghost" onClick={() => set({ off: columns.map((c) => c.key) })}>
                هیچ‌کدام
              </Button>
            </div>
          </div>
          <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {list.map(({ column, on }, i) => (
              <li key={column.key} className="flex items-center gap-2 px-3 py-1">
                <div className="min-w-0 grow">
                  <Checkbox label={column.header} checked={on} onChange={(v) => toggle(column.key, v)} />
                </div>
                <IconButton
                  label={`بالاتر بردن ${column.header}`}
                  data-export-move={`${column.key}:-1`}
                  disabled={i === 0}
                  onClick={() => move(column.key, -1)}
                >
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton
                  label={`پایین‌تر بردن ${column.header}`}
                  data-export-move={`${column.key}:1`}
                  disabled={i === list.length - 1}
                  onClick={() => move(column.key, 1)}
                >
                  <ArrowDown className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Choice label="خروجی به">
              <Segmented
                label="خروجی به"
                fill
                value={prefs.format}
                onChange={(format) => set({ format })}
                options={[
                  { value: 'xlsx', label: 'اکسل' },
                  { value: 'csv', label: 'CSV' },
                  { value: 'print', label: 'چاپ یا PDF' },
                  { value: 'view', label: 'نمایش در برنامه' },
                ]}
              />
            </Choice>
          </div>
          {kinds.has('money') && (
            <Choice label="مبالغ">
              {
                <Segmented
                  label="مبالغ"
                  fill
                  value={prefs.money}
                  onChange={(money) => set({ money })}
                  options={[
                    { value: 'toman', label: 'تومان' },
                    { value: 'rial', label: 'ریال' },
                  ]}
                />
              }
            </Choice>
          )}
          {(kinds.has('date') || kinds.has('datetime')) && (
            <Choice label="تاریخ‌ها">
              {
                <Segmented
                  label="تاریخ‌ها"
                  fill
                  value={prefs.dates}
                  onChange={(dates) => set({ dates })}
                  options={[
                    { value: 'jalali', label: 'شمسی' },
                    { value: 'gregorian', label: 'میلادی' },
                  ]}
                />
              }
            </Choice>
          )}
          {prefs.format === 'print' && (
            <Choice label="برگه">
              <Segmented
                label="برگه"
                fill
                value={prefs.orientation ?? orientationFor(chosen)}
                onChange={(orientation) => set({ orientation })}
                options={[
                  { value: 'portrait', label: 'ایستاده' },
                  { value: 'landscape', label: 'خوابیده' },
                ]}
              />
            </Choice>
          )}
          {toFile && (
            <Field label="نام فایل">
              {(id) => <TextInput id={id} value={file} onChange={(e) => setFile(e.target.value)} />}
            </Field>
          )}
        </div>
        {prefs.format === 'print' && (
          <p className="text-sm text-ink-3">
            برای PDF، در پنجره چاپ «ذخیره به‌صورت PDF» (Save as PDF) را به‌جای چاپگر انتخاب کنید.
          </p>
        )}
        {(kinds.has('money') || kinds.has('qty') || kinds.has('number')) && (
          <Switch label="سطر جمع در پایان" checked={prefs.totals} onChange={(totals) => set({ totals })} />
        )}
      </div>
    </Dialog>
  );
}

/** A named group of choices (its name shown, and given to the group for screen readers). */
function Choice({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      {children}
    </div>
  );
}
