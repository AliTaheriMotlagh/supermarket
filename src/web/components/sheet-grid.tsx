// The file viewer's grid: one sheet's cells with Excel's keys, mouse and clipboard, right to left.
// Only the rows in view are drawn, so a sheet of a hundred thousand rows scrolls like one of ten.
// Keys: arrows move (Shift selects), Enter or F2 or typing edits, Enter/Tab finish and move on, Esc
// cancels, Delete clears, Ctrl+C/X/V copy, cut and paste as Excel does, Ctrl+A selects all,
// Ctrl+Z/Y undo and redo. Clicking a column's name selects the column; its arrow sorts it.

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cx, fa } from '#ui/index.ts';
import {
  type Cell,
  type CellChange,
  copyText,
  displayCell,
  editText,
  isEmpty,
  numberOf,
  parseInput,
  pastedRows,
  type Range,
  rangeOf,
  type Sheet,
} from '../lib/sheet.ts';
import { columnName, isDateCell } from '../lib/xlsx.ts';

/** `row` is a place in the list shown (after finding), `col` a column of the sheet. */
export type Pos = { row: number; col: number };
export type Selection = { anchor: Pos; cursor: Pos };

const ROW = 32;
const HEAD = 36;
const OVERSCAN = 10;

type Editing = { row: number; col: number; text: string; header?: boolean };

export function SheetGrid({
  sheet,
  view,
  spare,
  columns,
  selection,
  onSelection,
  onChange,
  sort,
  onSort,
  onUndo,
  onRedo,
  label,
  className,
}: {
  sheet: Sheet;
  /** The sheet's rows shown, in order (the header row is never among them). */
  view: number[];
  /** Empty rows drawn under the last, to type new rows into. */
  spare: number;
  columns: number;
  selection: Selection;
  onSelection: (s: Selection) => void;
  onChange: (changes: CellChange[]) => void;
  sort: { col: number; dir: 'asc' | 'desc' } | null;
  onSort: (col: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  label: string;
  className?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 600 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const dragging = useRef(false);
  const height = view.length + spare;
  const lastRow = Math.max(height - 1, 0);
  const lastCol = Math.max(columns - 1, 0);

  /** The sheet row a place in the list stands for: spare rows follow the sheet's last row. */
  const rowAt = (pos: number) => (pos < view.length ? view[pos]! : sheet.rows.length + (pos - view.length));
  const cellAt = (pos: number, col: number): Cell => sheet.rows[rowAt(pos)]?.[col] ?? null;
  const range = rangeOf(selection.anchor, selection.cursor);
  const rowsOf = (r: Range) => Array.from({ length: r.bottom - r.top + 1 }, (_, i) => rowAt(r.top + i));

  const widths = useMemo(() => columnWidths(sheet, view, columns), [sheet, view, columns]);
  const rowHeadWidth = Math.max(48, String(sheet.rows.length + spare).length * 9 + 24);
  const first = Math.max(0, Math.floor(scroll.top / ROW) - OVERSCAN);
  const last = Math.min(height, Math.ceil((scroll.top + scroll.height) / ROW) + OVERSCAN);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScroll({ top: el.scrollTop, height: el.clientHeight || 600 });
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  // Keep the cell the keys move to in view: rows by arithmetic (they may not be drawn yet), columns by
  // the browser once the row is there. The container's scroll padding keeps it clear of the headers.
  const follow = useRef(false);
  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    const el = box.current;
    if (!el) return;
    const top = selection.cursor.row * ROW;
    const room = el.clientHeight - HEAD;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW > el.scrollTop + room) el.scrollTop = top + ROW - room;
    requestAnimationFrame(() =>
      document
        .getElementById(cellId(id, selection.cursor))
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }),
    );
  }, [selection.cursor, id]);

  const select = (cursor: Pos, extend = false) => {
    const c = { row: clamp(cursor.row, 0, lastRow), col: clamp(cursor.col, 0, lastCol) };
    follow.current = true;
    onSelection({ anchor: extend ? selection.anchor : c, cursor: c });
  };

  const startEdit = (pos: Pos, text?: string) => {
    if (pos.row > lastRow) return;
    setEditing({ ...pos, text: text ?? editText(cellAt(pos.row, pos.col)) });
  };

  const commit = (e: Editing, move?: Pos) => {
    setEditing(null);
    if (e.header) {
      const before = sheet.rows[0]?.[e.col] ?? null;
      const value = e.text.trim() || null;
      if (value !== before) onChange([{ row: 0, col: e.col, value }]);
    } else {
      const before = cellAt(e.row, e.col);
      const value = parseInput(e.text, before);
      if (!sameCell(value, before)) onChange([{ row: rowAt(e.row), col: e.col, value }]);
    }
    if (move) select({ row: e.row + move.row, col: e.col + move.col });
    box.current?.focus({ preventScroll: true });
  };

  const clear = () => {
    const changes: CellChange[] = [];
    for (const row of rowsOf(range))
      for (let col = range.left; col <= range.right; col++)
        if (!isEmpty(sheet.rows[row]?.[col] ?? null)) changes.push({ row, col, value: null });
    if (changes.length) onChange(changes);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing || e.target !== box.current) return;
    const mod = e.ctrlKey || e.metaKey;
    const { cursor } = selection;
    const page = Math.max(1, Math.floor((scroll.height - HEAD) / ROW) - 1);
    const key = e.key;
    const done = () => e.preventDefault();
    if (mod && (e.code === 'KeyZ' || key === 'z')) {
      done();
      return e.shiftKey ? onRedo() : onUndo();
    }
    if (mod && (e.code === 'KeyY' || key === 'y')) {
      done();
      return onRedo();
    }
    if (mod && (e.code === 'KeyA' || key === 'a')) {
      done();
      return onSelection({
        anchor: { row: 0, col: 0 },
        cursor: { row: Math.max(view.length - 1, 0), col: lastCol },
      });
    }
    // Right to left: the right arrow goes to the column before, the left arrow to the one after.
    const moves: Record<string, Pos> = {
      ArrowUp: { row: -1, col: 0 },
      ArrowDown: { row: 1, col: 0 },
      ArrowRight: { row: 0, col: -1 },
      ArrowLeft: { row: 0, col: 1 },
      PageUp: { row: -page, col: 0 },
      PageDown: { row: page, col: 0 },
    };
    const m = moves[key];
    if (m) {
      done();
      if (mod) {
        const row = m.row < 0 ? 0 : m.row > 0 ? Math.max(view.length - 1, 0) : cursor.row;
        const col = m.col < 0 ? 0 : m.col > 0 ? lastCol : cursor.col;
        return select({ row, col }, e.shiftKey);
      }
      return select({ row: cursor.row + m.row, col: cursor.col + m.col }, e.shiftKey);
    }
    if (key === 'Home') {
      done();
      return select({ row: mod ? 0 : cursor.row, col: 0 }, e.shiftKey);
    }
    if (key === 'End') {
      done();
      return select({ row: mod ? Math.max(view.length - 1, 0) : cursor.row, col: lastCol }, e.shiftKey);
    }
    if (key === 'Enter' || key === 'F2') {
      done();
      return startEdit(cursor);
    }
    if (key === 'Delete' || key === 'Backspace') {
      done();
      return clear();
    }
    if (key.length === 1 && !mod && !e.altKey) {
      done();
      startEdit(cursor, key);
    }
  };

  const onCopy = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', copyText(sheet, rowsOf(range), range.left, range.right));
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const block = pastedRows(text);
    const base = rowAt(selection.cursor.row);
    const changes: CellChange[] = [];
    block.forEach((cells, i) => {
      cells.forEach((t, j) => {
        changes.push({
          row: base + i,
          col: selection.cursor.col + j,
          value: parseInput(t, sheet.rows[base + i]?.[selection.cursor.col + j] ?? null),
        });
      });
    });
    onChange(changes);
    const bottom = selection.cursor.row + block.length - 1;
    const right = selection.cursor.col + Math.max(...block.map((r) => r.length)) - 1;
    onSelection({
      anchor: selection.cursor,
      cursor: { row: Math.min(bottom, lastRow + block.length), col: right },
    });
  };

  const down = (e: PointerEvent, pos: Pos) => {
    // An open editor saves itself as it loses the focus to the grid.
    if (e.button !== 0) return;
    dragging.current = e.pointerType === 'mouse';
    onSelection({ anchor: e.shiftKey ? selection.anchor : pos, cursor: pos });
  };

  useEffect(() => {
    const up = () => {
      dragging.current = false;
    };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  const selectColumn = (col: number) => {
    onSelection({ anchor: { row: 0, col }, cursor: { row: Math.max(view.length - 1, 0), col } });
    box.current?.focus({ preventScroll: true });
  };
  const selectRow = (row: number) => onSelection({ anchor: { row, col: 0 }, cursor: { row, col: lastCol } });

  const total = widths.reduce((a, b) => a + b, 0) + rowHeadWidth;
  const active = selection.cursor;
  const visible = Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i);

  return (
    <div
      ref={box}
      role="grid"
      aria-label={label}
      aria-rowcount={height + 1}
      aria-colcount={columns + 1}
      aria-multiselectable="true"
      aria-activedescendant={
        editing || active.row < first || active.row >= last ? undefined : cellId(id, active)
      }
      tabIndex={0}
      onKeyDown={onKeyDown}
      onCopy={onCopy}
      onCut={(e) => {
        onCopy(e);
        if (!editing) clear();
      }}
      onPaste={onPaste}
      onScroll={(e) => {
        const el = e.currentTarget;
        setScroll((s) =>
          s.top === el.scrollTop ? s : { top: el.scrollTop, height: el.clientHeight || s.height },
        );
      }}
      style={{ scrollPaddingTop: HEAD, scrollPaddingInlineStart: rowHeadWidth }}
      className={cx(
        'relative overflow-auto overscroll-contain rounded-xl border border-line bg-surface text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus',
        className,
      )}
    >
      <table
        role="presentation"
        className="border-separate border-spacing-0"
        style={{ width: total, tableLayout: 'fixed' }}
      >
        <colgroup>
          <col style={{ width: rowHeadWidth }} />
          {widths.map((w, i) => (
            <col key={i} style={{ width: w }} />
          ))}
        </colgroup>
        <thead>
          <tr role="row" aria-rowindex={1} style={{ height: HEAD }}>
            <th
              role="columnheader"
              className="sticky start-0 top-0 z-30 border-e border-b border-line-strong bg-surface-2"
            >
              <span className="sr-only">ردیف</span>
            </th>
            {widths.map((_, col) => {
              const title = sheet.header ? displayCell(sheet.rows[0]?.[col] ?? null) : '';
              const sorted = sort?.col === col ? sort.dir : null;
              const inRange = col >= range.left && col <= range.right;
              const editingHere = editing?.header && editing.col === col;
              return (
                <th
                  key={col}
                  role="columnheader"
                  aria-colindex={col + 2}
                  aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                  className={cx(
                    'group sticky top-0 z-20 border-e border-b border-line-strong p-0 text-start text-xs font-semibold',
                    inRange ? 'bg-primary-soft text-primary-soft-ink' : 'bg-surface-2 text-ink-2',
                  )}
                >
                  {editingHere ? (
                    <CellEditor
                      label={`عنوان ستون ${columnName(col)}`}
                      value={editing.text}
                      onText={(text) => setEditing({ ...editing, text })}
                      onDone={(how) => (how === 'cancel' ? setEditing(null) : commit(editing))}
                    />
                  ) : (
                    <div className="flex h-full items-center">
                      <button
                        type="button"
                        tabIndex={-1}
                        className="h-full min-w-0 grow truncate px-2 text-start"
                        title={title || columnName(col)}
                        onClick={() => selectColumn(col)}
                        onDoubleClick={() =>
                          sheet.header &&
                          setEditing({
                            row: -1,
                            col,
                            header: true,
                            text: editText(sheet.rows[0]?.[col] ?? null),
                          })
                        }
                      >
                        {title || <span className="num text-ink-3">{columnName(col)}</span>}
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={`مرتب‌سازی ${title || columnName(col)}`}
                        title={
                          sorted === 'asc'
                            ? 'مرتب‌شده از کم به زیاد'
                            : sorted === 'desc'
                              ? 'مرتب‌شده از زیاد به کم'
                              : 'مرتب‌سازی'
                        }
                        onClick={() => {
                          onSort(col);
                          box.current?.focus({ preventScroll: true });
                        }}
                        className={cx(
                          'me-1 grid size-6 shrink-0 place-items-center rounded text-ink-3 hover:bg-surface-3 hover:text-ink',
                          !sorted &&
                            'opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100',
                        )}
                      >
                        {sorted === 'asc' ? (
                          <ArrowUp className="size-3.5" />
                        ) : sorted === 'desc' ? (
                          <ArrowDown className="size-3.5" />
                        ) : (
                          <ArrowUpDown className="size-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {first > 0 && <tr aria-hidden style={{ height: first * ROW }} />}
          {visible.map((pos) => {
            const sheetRow = rowAt(pos);
            const rowSelected = pos >= range.top && pos <= range.bottom;
            const isSpare = pos >= view.length;
            return (
              <tr key={pos} role="row" aria-rowindex={pos + 2} style={{ height: ROW }}>
                <th
                  role="rowheader"
                  scope="row"
                  className={cx(
                    'num sticky start-0 z-10 cursor-pointer border-e border-b border-line p-0 text-center text-xs font-normal select-none',
                    rowSelected ? 'bg-primary-soft text-primary-soft-ink' : 'bg-surface-2 text-ink-3',
                  )}
                  onPointerDown={(e) => {
                    if (e.button === 0) selectRow(pos);
                  }}
                >
                  {isSpare ? '' : fa(sheetRow + 1)}
                </th>
                {widths.map((_, col) => {
                  const value = sheet.rows[sheetRow]?.[col] ?? null;
                  const selected = rowSelected && col >= range.left && col <= range.right;
                  const isActive = active.row === pos && active.col === col;
                  const editingHere =
                    !!editing && !editing.header && editing.row === pos && editing.col === col;
                  const text = displayCell(value);
                  const numeric =
                    typeof value === 'number' ||
                    isDateCell(value) ||
                    (typeof value === 'string' && numberOf(value) !== null);
                  return (
                    <td
                      key={col}
                      id={cellId(id, { row: pos, col })}
                      role="gridcell"
                      aria-colindex={col + 2}
                      aria-selected={selected}
                      title={text.length > 24 ? text : undefined}
                      onPointerDown={(e) => down(e, { row: pos, col })}
                      onPointerEnter={() => {
                        if (dragging.current)
                          onSelection({ anchor: selection.anchor, cursor: { row: pos, col } });
                      }}
                      onDoubleClick={() => startEdit({ row: pos, col })}
                      className={cx(
                        'relative truncate border-e border-b border-line px-2 whitespace-nowrap',
                        numeric && 'num text-end',
                        typeof value === 'boolean' && 'text-center',
                        selected && !isActive && 'bg-primary-soft/70',
                        isActive && 'outline-2 -outline-offset-2 outline-primary',
                      )}
                    >
                      {editingHere ? (
                        <CellEditor
                          label={`خانه ${columnName(col)}${fa(sheetRow + 1)}`}
                          value={editing.text}
                          onText={(t) => setEditing({ ...editing, text: t })}
                          onDone={(how) => {
                            if (how === 'cancel') {
                              setEditing(null);
                              box.current?.focus({ preventScroll: true });
                            } else
                              commit(
                                editing,
                                {
                                  enter: { row: 1, col: 0 },
                                  up: { row: -1, col: 0 },
                                  next: { row: 0, col: 1 },
                                  previous: { row: 0, col: -1 },
                                  stay: undefined,
                                }[how],
                              );
                          }}
                        />
                      ) : (
                        text
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {last < height && <tr aria-hidden style={{ height: (height - last) * ROW }} />}
        </tbody>
      </table>
    </div>
  );
}

type Done = 'enter' | 'up' | 'next' | 'previous' | 'stay' | 'cancel';

function CellEditor({
  label,
  value,
  onText,
  onDone,
}: {
  label: string;
  value: string;
  onText: (t: string) => void;
  onDone: (how: Done) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const finish = (how: Done) => {
    if (settled.current) return;
    settled.current = true;
    onDone(how);
  };
  return (
    <input
      ref={ref}
      aria-label={label}
      value={value}
      dir="auto"
      onChange={(e) => onText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(e.shiftKey ? 'up' : 'enter');
        } else if (e.key === 'Tab') {
          e.preventDefault();
          finish(e.shiftKey ? 'previous' : 'next');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish('cancel');
        }
      }}
      onBlur={() => finish('stay')}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute inset-0 z-10 w-full bg-surface px-2 text-sm text-ink outline-2 -outline-offset-2 outline-primary"
    />
  );
}

const cellId = (grid: string, p: Pos) => `${grid}-r${p.row}-c${p.col}`;
const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

const sameCell = (a: Cell, b: Cell) =>
  a === b || (isEmpty(a) && isEmpty(b)) || (isDateCell(a) && isDateCell(b) && a.date === b.date);

/** Each column wide enough for its name and the longest of the first rows shown, within limits. */
function columnWidths(sheet: Sheet, view: number[], columns: number): number[] {
  const sample = view.slice(0, 300);
  return Array.from({ length: columns }, (_, col) => {
    let chars = sheet.header ? displayCell(sheet.rows[0]?.[col] ?? null).length + 2 : 3;
    for (const r of sample) {
      const n = displayCell(sheet.rows[r]?.[col] ?? null).length;
      if (n > chars) chars = n;
    }
    return Math.round(Math.min(Math.max(chars * 7.5 + 24, 72), 320));
  });
}
