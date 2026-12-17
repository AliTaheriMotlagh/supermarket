// «باز کردن فایل اکسل»: opens an Excel or text file on this computer (nothing goes to the server),
// shows every sheet as a grid to read, find, sort and edit, and saves it again as Excel or CSV, or
// prints it. For a computer without Excel, and for a quick look at an exported list. A product or
// party list can go straight to its import.

import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BetweenHorizontalStart,
  BetweenVerticalStart,
  ClipboardPaste,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  PackagePlus,
  Printer,
  Redo2,
  Save,
  ShieldCheck,
  Trash2,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useNavigate } from 'react-router';
import {
  Badge,
  Button,
  cx,
  fa,
  IconButton,
  PageHeader,
  SearchBox,
  Select,
  Switch,
  Tabs,
  useFeedback,
} from '#ui/index.ts';
import { type Pos, type Selection, SheetGrid } from '../components/sheet-grid.tsx';
import { toCsv } from '../lib/csv.ts';
import { isDesktop, printDocument } from '../lib/desktop.ts';
import { download } from '../lib/export.ts';
import { handOff, takeBook } from '../lib/handoff.ts';
import { orientationFor, saveTableJob } from '../lib/print-job.ts';
import { useSession } from '../lib/session.tsx';
import {
  type Book,
  type Cell,
  type CellChange,
  deleteColumns,
  deleteRows,
  displayCell,
  editText,
  findRows,
  type History,
  historyOf,
  insertColumn,
  insertRows,
  looksLikeHeader,
  numberOf,
  parseInput,
  pastedRows,
  plainCell,
  rangeOf,
  record,
  redo,
  type Sheet,
  setCells,
  sortRows,
  statsOf,
  trimRows,
  undo,
  widthOf,
  withSheet,
} from '../lib/sheet.ts';
import { type BookFile, ENCODINGS, readBookBytes, type TextEncoding } from '../lib/table-file.ts';
import { columnName, writeWorkbook, type XlsxSheet } from '../lib/xlsx.ts';

/** Bigger files are better opened in Excel itself. */
const MAX_BYTES = 50 * 1024 * 1024;
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const START: Selection = { anchor: { row: 0, col: 0 }, cursor: { row: 0, col: 0 } };

type Source = { bytes: Uint8Array; fileName: string; encoding: BookFile['encoding'] };

/** A file's sheets as the viewer holds them: empty edges trimmed, a header row where one shows. */
export function bookOf(file: BookFile, fileName: string): Book {
  return {
    name: fileName.replace(/\.[^.]+$/, '') || 'فایل',
    sheets: file.sheets.map((s, i) => {
      const rows = trimRows(s.rows);
      return { name: s.name || `برگه ${fa(i + 1)}`, rows, header: looksLikeHeader(rows) };
    }),
  };
}

/** A sheet as the workbook writer takes it: each cell keeps its type. */
export function xlsxSheetOf(s: Sheet): XlsxSheet {
  const width = widthOf(s);
  const head = s.header ? (s.rows[0] ?? []) : [];
  return {
    name: s.name,
    header: s.header,
    columns: Array.from({ length: width }, (_, i) => ({
      header: s.header ? plainCell(head[i] ?? null) : '',
      kind: 'auto' as const,
    })),
    rows: s.header ? s.rows.slice(1) : s.rows,
  };
}

/** A sheet as CSV text Excel opens in Persian (numbers stay numbers, the rest plain text). */
export function csvOf(s: Sheet): string {
  const width = widthOf(s);
  const rows = s.rows.map((r) =>
    Array.from({ length: width }, (_, i) => {
      const c = r[i] ?? null;
      return typeof c === 'number' ? c : plainCell(c);
    }),
  );
  return `﻿${toCsv(rows)}`;
}

export function FilesPage() {
  const { toast, confirm } = useFeedback();
  const { can } = useSession();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState<History<Book> | null>(() => {
    const book = takeBook();
    return book ? historyOf(book) : null;
  });
  const [saved, setSaved] = useState<Book | null>(() => history?.present ?? null);
  const [source, setSource] = useState<Source | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<Selection>(START);
  const [sort, setSort] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  /** Set when the sheet goes on to an import: its changes go with it, so leaving needs no question. */
  const handing = useRef(false);

  const book = history?.present ?? null;
  const sheet = book?.sheets[sheetIndex] ?? null;
  const dirty = !!history && history.present !== saved;
  const view = useMemo(() => (sheet ? findRows(sheet, query) : []), [sheet, query]);
  const searching = query.trim() !== '';
  const columns = sheet ? Math.max(widthOf(sheet), 1) + 1 : 1;
  const spare = searching ? 0 : Math.max(3, 30 - view.length);
  const height = view.length + spare;
  // The selection stays on the grid when rows go (a search, a deleted row).
  const sel = clampSelection(selection, Math.max(height - 1, 0), columns - 1);
  const range = rangeOf(sel.anchor, sel.cursor);
  const rowAt = useCallback(
    (pos: number) => (pos < view.length ? view[pos]! : (sheet?.rows.length ?? 0) + (pos - view.length)),
    [view, sheet],
  );

  // ── Opening ──
  const replaceOk = async () =>
    !dirty ||
    (await confirm({
      title: 'تغییرها ذخیره نشده',
      message: 'فایل باز تغییرهای ذخیره‌نشده دارد. بدون ذخیره کنار گذاشته شود؟',
      confirmLabel: 'کنار گذاشتن تغییرها',
      danger: true,
    }));

  const show = (next: Book, from: Source | null) => {
    setHistory(historyOf(next));
    setSaved(next);
    setSource(from);
    setSheetIndex(0);
    setQuery('');
    setSort(null);
    setSelection(START);
  };

  const openFile = async (file: File, encoding: TextEncoding = 'auto') => {
    if (file.size > MAX_BYTES) {
      toast('این فایل بزرگ‌تر از ۵۰ مگابایت است؛ آن را در اکسل باز کنید.', 'error');
      return;
    }
    if (!(await replaceOk())) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const read = await readBookBytes(bytes, file.name, encoding);
      show(bookOf(read, file.name), { bytes, fileName: file.name, encoding: read.encoding });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const reread = async (encoding: TextEncoding) => {
    if (!source || !(await replaceOk())) return;
    try {
      const read = await readBookBytes(source.bytes, source.fileName, encoding);
      show(bookOf(read, source.fileName), { ...source, encoding: read.encoding });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const newTable = async (rows: string[][] = []) => {
    if (!(await replaceOk())) return;
    const cells = rows.map((r) => r.map((t) => parseInput(t, null)));
    const trimmed = trimRows(cells);
    show(
      { name: 'جدول تازه', sheets: [{ name: 'برگه ۱', rows: trimmed, header: looksLikeHeader(trimmed) }] },
      null,
    );
  };

  // A table copied from Excel or a web page, pasted while no file is open, opens as a new table.
  useEffect(() => {
    if (book) return;
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, [contenteditable="true"]')) return;
      const text = e.clipboardData?.getData('text/plain');
      if (!text?.trim()) return;
      e.preventDefault();
      void newTable(pastedRows(text));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  // ── Changing ──
  const apply = (fn: (s: Sheet) => Sheet, keepSort = false) => {
    setHistory((h) => {
      if (!h) return h;
      const current = h.present.sheets[sheetIndex];
      return current ? record(h, withSheet(h.present, sheetIndex, fn(current))) : h;
    });
    if (!keepSort) setSort(null);
  };
  const change = (changes: CellChange[]) => apply((s) => setCells(s, changes));
  const doUndo = () => setHistory((h) => h && undo(h));
  const doRedo = () => setHistory((h) => h && redo(h));

  const selectedRows = () =>
    Array.from({ length: range.bottom - range.top + 1 }, (_, i) => range.top + i)
      .filter((p) => p < view.length)
      .map((p) => view[p]!);

  const sortBy = (col: number, dir?: 'asc' | 'desc') => {
    const next = dir ?? (sort?.col === col && sort.dir === 'asc' ? 'desc' : 'asc');
    apply((s) => sortRows(s, col, next), true);
    setSort({ col, dir: next });
  };

  const removeRows = () => {
    const rows = selectedRows();
    if (!rows.length) return;
    apply((s) => deleteRows(s, rows));
    toast(`${fa(rows.length)} ردیف حذف شد`, 'success', { action: { label: 'برگرداندن', onClick: doUndo } });
  };

  const removeColumns = () => {
    const cols = Array.from({ length: range.right - range.left + 1 }, (_, i) => range.left + i).filter(
      (c) => c < columns - 1,
    );
    if (!cols.length) return;
    apply((s) => deleteColumns(s, cols));
    toast(`${fa(cols.length)} ستون حذف شد`, 'success', { action: { label: 'برگرداندن', onClick: doUndo } });
  };

  // ── Saving and printing ──
  const saveXlsx = async () => {
    if (!book) return;
    try {
      download({
        name: `${book.name}.xlsx`,
        type: XLSX_TYPE,
        bytes: await writeWorkbook(book.sheets.map(xlsxSheetOf)),
      });
      setSaved(book);
      toast(isDesktop() ? `«${book.name}.xlsx» در پوشه Downloads ذخیره شد` : 'فایل اکسل ذخیره شد');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const saveCsv = () => {
    if (!book || !sheet) return;
    const name = book.sheets.length > 1 ? `${book.name} - ${sheet.name}` : book.name;
    download({
      name: `${name}.csv`,
      type: 'text/csv;charset=utf-8',
      bytes: new TextEncoder().encode(csvOf(sheet)),
    });
    if (book.sheets.length === 1) setSaved(book);
    toast(
      book.sheets.length > 1
        ? 'برگه فعلی در قالب CSV ذخیره شد (CSV یک برگه بیشتر ندارد)'
        : isDesktop()
          ? `«${name}.csv» در پوشه Downloads ذخیره شد`
          : 'فایل CSV ذخیره شد',
    );
  };

  const print = () => {
    if (!book || !sheet) return;
    const width = Math.max(widthOf(sheet), 1);
    const sample = view.slice(0, 300);
    try {
      saveTableJob({
        title: book.sheets.length > 1 ? `${book.name} — ${sheet.name}` : book.name,
        subtitle: searching ? `${fa(view.length)} ردیف · جستجو: ${query}` : `${fa(view.length)} ردیف`,
        columns: Array.from({ length: width }, (_, i) => ({
          header: (sheet.header ? displayCell(sheet.rows[0]?.[i] ?? null) : '') || columnName(i),
          numeric: sample.some((r) => numberOf(sheet.rows[r]?.[i] ?? null) !== null),
        })),
        rows: view.map((r) =>
          Array.from({ length: width }, (_, i) => displayCell(sheet.rows[r]?.[i] ?? null)),
        ),
        orientation: orientationFor(width),
      });
      printDocument('/print/table');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const close = async () => {
    if (!(await replaceOk())) return;
    setHistory(null);
    setSaved(null);
    setSource(null);
  };

  const toImport = (to: '/products/import' | '/parties/import') => {
    if (!book || !sheet) return;
    const file = new File([csvOf(sheet)], `${book.name}.csv`, { type: 'text/csv' });
    handOff({ to: 'import', file });
    handing.current = true;
    navigate(to);
  };

  // Ctrl+S saves, Ctrl+P prints the sheet (not the page around it).
  useEffect(() => {
    if (!book) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.code === 'KeyS') {
        e.preventDefault();
        void saveXlsx();
      } else if (e.code === 'KeyP') {
        e.preventDefault();
        print();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Leaving with unsaved changes asks first: another screen in the app, or closing the window.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !handing.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    void confirm({
      title: 'تغییرها ذخیره نشده',
      message: 'اگر از این صفحه بروید، تغییرهای فایل از دست می‌رود.',
      confirmLabel: 'رفتن بدون ذخیره',
      danger: true,
    }).then((ok) => (ok ? blocker.proceed() : blocker.reset()));
  }, [blocker, confirm]);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const drop = {
    onDragOver: (e: React.DragEvent) => {
      if (![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      setDragOver(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer.files[0];
      if (f) void openFile(f);
    },
  };

  const picker = (
    <input
      ref={input}
      type="file"
      hidden
      accept=".xlsx,.csv,.tsv,.txt,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) void openFile(f);
      }}
    />
  );

  if (!book || !sheet)
    return (
      <div {...drop}>
        {picker}
        <PageHeader
          title="باز کردن فایل اکسل"
          subtitle="دیدن، ویرایش، چاپ و ذخیره فایل‌های اکسل و CSV، بدون نیاز به اکسل"
        />
        <div
          className={cx(
            'flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed px-6 py-14 text-center transition-colors',
            dragOver ? 'border-primary bg-primary-soft/50' : 'border-line-strong bg-surface',
          )}
        >
          <div className="grid size-16 place-items-center rounded-2xl bg-primary-soft text-primary-soft-ink">
            <FileSpreadsheet className="size-8" aria-hidden />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold">فایل را اینجا رها کنید</h2>
            <p className="text-sm text-ink-2">اکسل (xlsx)، CSV یا فایل متنی، با هر کدگذاری فارسی</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              size="lg"
              icon={<FolderOpen className="size-5" />}
              loading={busy}
              onClick={() => input.current?.click()}
            >
              انتخاب فایل
            </Button>
            <Button
              size="lg"
              variant="secondary"
              icon={<FilePlus2 className="size-5" />}
              onClick={() => void newTable()}
            >
              جدول تازه
            </Button>
          </div>
          <p className="flex items-center gap-1.5 text-sm text-ink-3">
            <ClipboardPaste className="size-4" aria-hidden />
            جدولی را از اکسل یا صفحه‌ای کپی کرده‌اید؟ همین‌جا Ctrl+V بزنید.
          </p>
          <p className="flex items-center gap-1.5 text-xs text-ink-3">
            <ShieldCheck className="size-4 text-good" aria-hidden />
            فایل روی همین دستگاه باز می‌شود و به سرور فرستاده نمی‌شود.
          </p>
        </div>
      </div>
    );

  const active = sel.cursor;
  const activeRow = rowAt(active.row);
  const stats = statsOf(
    sheet,
    Array.from({ length: range.bottom - range.top + 1 }, (_, i) => range.top + i)
      .filter((p) => p < height)
      .map(rowAt),
    range.left,
    range.right,
  );
  const totalRows = sheet.rows.length - (sheet.header ? 1 : 0);

  return (
    <div {...drop} className="relative flex flex-col gap-3">
      {picker}
      {dragOver && (
        <div className="pointer-events-none absolute inset-0 z-40 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-primary-soft/70 text-lg font-semibold text-primary-soft-ink">
          رها کنید تا این فایل باز شود
        </div>
      )}
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <FileSpreadsheet className="size-6 text-primary" aria-hidden />
            {book.name}
            {dirty && <Badge tone="warn">ذخیره نشده</Badge>}
          </span>
        }
        subtitle={`${fa(book.sheets.length)} برگه · ${fa(totalRows)} ردیف`}
        actions={
          <>
            <Button icon={<Save className="size-4" />} onClick={() => void saveXlsx()} kbd="Ctrl S">
              ذخیره اکسل
            </Button>
            <Button variant="secondary" onClick={saveCsv}>
              ذخیره CSV
            </Button>
            <Button variant="secondary" icon={<Printer className="size-4" />} onClick={print}>
              چاپ
            </Button>
            <Button
              variant="ghost"
              icon={<FolderOpen className="size-4" />}
              onClick={() => input.current?.click()}
            >
              فایل دیگر
            </Button>
            <IconButton label="بستن فایل" onClick={() => void close()}>
              <X className="size-5" />
            </IconButton>
          </>
        }
      />

      {book.sheets.length > 1 && (
        <Tabs
          value={String(sheetIndex)}
          onChange={(v) => {
            setSheetIndex(Number(v));
            setSelection(START);
            setSort(null);
          }}
          items={book.sheets.map((s, i) => ({
            value: String(i),
            label: s.name,
            count: s.rows.length - (s.header ? 1 : 0),
          }))}
        />
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="جستجو در ردیف‌ها…"
          className="w-full sm:w-64"
        />
        <Switch
          label="ردیف اول، عنوان ستون‌هاست"
          checked={sheet.header}
          onChange={(header) => apply((s) => ({ ...s, header }), true)}
        />
        {source && source.encoding !== 'xlsx' && (
          <Select
            aria-label="کدگذاری فایل"
            className="w-auto"
            value={source.encoding}
            onChange={(e) => void reread(e.target.value as TextEncoding)}
          >
            {ENCODINGS.filter((e) => e.value !== 'auto').map((e) => (
              <option key={e.value} value={e.value}>
                {e.label}
              </option>
            ))}
          </Select>
        )}
        <div className="ms-auto flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="ویرایش جدول">
          <IconButton label="برگرداندن (Ctrl+Z)" disabled={!history?.past.length} onClick={doUndo}>
            <Undo2 className="size-4.5" />
          </IconButton>
          <IconButton label="دوباره (Ctrl+Y)" disabled={!history?.future.length} onClick={doRedo}>
            <Redo2 className="size-4.5" />
          </IconButton>
          <span className="mx-1 h-6 w-px bg-line" aria-hidden />
          <IconButton
            label={searching ? 'برای افزودن ردیف، جستجو را پاک کنید' : 'ردیف تازه زیر این ردیف'}
            disabled={searching}
            onClick={() => {
              apply((s) => insertRows(s, rowAt(active.row) + 1));
              setSelection({
                anchor: { row: active.row + 1, col: active.col },
                cursor: { row: active.row + 1, col: active.col },
              });
            }}
          >
            <BetweenHorizontalStart className="size-4.5" />
          </IconButton>
          <IconButton label="حذف ردیف‌های انتخاب‌شده" disabled={range.top >= view.length} onClick={removeRows}>
            <Trash2 className="size-4.5" />
          </IconButton>
          <IconButton
            label="ستون تازه کنار این ستون"
            onClick={() => apply((s) => insertColumn(s, active.col + 1))}
          >
            <BetweenVerticalStart className="size-4.5" />
          </IconButton>
          <IconButton
            label="حذف ستون‌های انتخاب‌شده"
            disabled={range.left >= columns - 1}
            onClick={removeColumns}
          >
            <Trash2 className="size-4.5 rotate-90" />
          </IconButton>
          <span className="mx-1 h-6 w-px bg-line" aria-hidden />
          <IconButton label="مرتب‌سازی این ستون از کم به زیاد" onClick={() => sortBy(active.col, 'asc')}>
            <ArrowUpNarrowWide className="size-4.5" />
          </IconButton>
          <IconButton label="مرتب‌سازی این ستون از زیاد به کم" onClick={() => sortBy(active.col, 'desc')}>
            <ArrowDownWideNarrow className="size-4.5" />
          </IconButton>
        </div>
      </div>

      <FormulaBar
        key={`${sheetIndex}:${activeRow}:${active.col}:${editText(sheet.rows[activeRow]?.[active.col] ?? null)}`}
        name={`${columnName(active.col)}${fa(activeRow + 1)}`}
        value={sheet.rows[activeRow]?.[active.col] ?? null}
        onCommit={(value) => change([{ row: activeRow, col: active.col, value }])}
      />

      <SheetGrid
        sheet={sheet}
        view={view}
        spare={spare}
        columns={columns}
        selection={sel}
        onSelection={setSelection}
        onChange={change}
        sort={sort}
        onSort={(col) => sortBy(col)}
        onUndo={doUndo}
        onRedo={doRedo}
        label={`جدول ${sheet.name}`}
        className="h-[calc(100dvh-22rem)] min-h-72"
      />

      <StatusBar stats={stats} found={searching ? view.length : null} total={totalRows} />

      {(can('catalog.write') || can('parties.write')) && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <span>این فایل فهرست کالا یا اشخاص است؟ برگه فعلی را وارد برنامه کنید:</span>
          {can('catalog.write') && (
            <Button
              size="sm"
              variant="ghost"
              icon={<PackagePlus className="size-4" />}
              onClick={() => toImport('/products/import')}
            >
              ورود کالا
            </Button>
          )}
          {can('parties.write') && (
            <Button
              size="sm"
              variant="ghost"
              icon={<UserPlus className="size-4" />}
              onClick={() => toImport('/parties/import')}
            >
              ورود اشخاص
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The active cell's name and its whole value, editable: for long text, and for touch screens. */
function FormulaBar({ name, value, onCommit }: { name: string; value: Cell; onCommit: (v: Cell) => void }) {
  const [text, setText] = useState(() => editText(value));
  const start = editText(value);
  const commit = () => {
    if (text !== start) onCommit(parseInput(text, value));
  };
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-1.5">
      <span
        className="num min-w-14 rounded-md bg-surface-2 px-2 py-1 text-center text-xs font-semibold text-ink-2"
        dir="ltr"
      >
        {name}
      </span>
      <input
        aria-label={`مقدار خانه ${name}`}
        className="input h-8 min-w-0 grow border-transparent bg-transparent shadow-none"
        dir="auto"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') setText(start);
        }}
        onBlur={commit}
      />
    </div>
  );
}

function StatusBar({
  stats,
  found,
  total,
}: {
  stats: ReturnType<typeof statsOf>;
  found: number | null;
  total: number;
}) {
  const n = (v: number) => fa(v.toLocaleString('en-US', { maximumFractionDigits: 3 }));
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-surface-2 px-3 py-2 text-xs text-ink-2"
    >
      {found !== null && (
        <span>
          {fa(found)} ردیف از {fa(total)} پیدا شد
        </span>
      )}
      {stats.cells > 1 && <span>{fa(stats.cells)} خانه انتخاب شده</span>}
      {stats.numbers > 0 && (
        <>
          <span>
            جمع: <b className="num text-ink">{n(stats.sum)}</b>
          </span>
          {stats.numbers > 1 && (
            <>
              <span>
                میانگین: <b className="num text-ink">{n(stats.sum / stats.numbers)}</b>
              </span>
              <span>
                کمینه: <b className="num text-ink">{n(stats.min)}</b>
              </span>
              <span>
                بیشینه: <b className="num text-ink">{n(stats.max)}</b>
              </span>
            </>
          )}
        </>
      )}
      {stats.numbers === 0 && stats.cells <= 1 && found === null && (
        <span className="text-ink-3">
          برای دیدن جمع، چند خانه یا یک ستون را انتخاب کنید؛ با دوبار زدن یا Enter، خانه ویرایش می‌شود.
        </span>
      )}
    </div>
  );
}

function clampSelection(s: Selection, maxRow: number, maxCol: number): Selection {
  const c = (p: Pos) => ({
    row: Math.min(Math.max(p.row, 0), maxRow),
    col: Math.min(Math.max(p.col, 0), maxCol),
  });
  const anchor = c(s.anchor);
  const cursor = c(s.cursor);
  return anchor.row === s.anchor.row &&
    anchor.col === s.anchor.col &&
    cursor.row === s.cursor.row &&
    cursor.col === s.cursor.col
    ? s
    : { anchor, cursor };
}
