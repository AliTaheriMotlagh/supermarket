// A table to print: a list or report from its «خروجی» dialog, or a sheet of the file viewer. The
// screen with the rows writes the job and opens /print/table, which reads it. Through localStorage, so
// the desktop app's print window and the browser's new tab both find it.

import { toFaDigits } from '#iran/text.ts';

export type TableJob = {
  title: string;
  /** Under the title: what the rows are («۱۲۳ ردیف · فیلتر: …»). */
  subtitle?: string;
  columns: { header: string; numeric: boolean }[];
  /** Cells as they print (Persian digits, grouped amounts, Jalali dates). */
  rows: string[][];
  totals?: string[] | null;
  orientation: 'portrait' | 'landscape';
};

export const TABLE_JOB = 'print:table';
/** About a hundred and fifty pages; longer lists belong in Excel. */
export const MAX_PRINT_ROWS = 5000;

/** Wide tables print across the page. */
export const orientationFor = (columns: number): TableJob['orientation'] =>
  columns > 6 ? 'landscape' : 'portrait';

export function saveTableJob(job: TableJob): void {
  if (job.rows.length > MAX_PRINT_ROWS)
    throw new Error(
      `برای چاپ حداکثر ${toFaDigits(MAX_PRINT_ROWS.toLocaleString('en-US'))} ردیف؛ فهرست را با جستجو یا فیلتر کوتاه کنید یا خروجی اکسل بگیرید.`,
    );
  try {
    localStorage.setItem(TABLE_JOB, JSON.stringify(job));
  } catch {
    throw new Error('این فهرست برای چاپ بزرگ است؛ آن را کوتاه‌تر کنید یا خروجی اکسل بگیرید.');
  }
}

export function readTableJob(): TableJob | null {
  try {
    const job = JSON.parse(localStorage.getItem(TABLE_JOB) ?? 'null') as TableJob | null;
    return job && Array.isArray(job.rows) && Array.isArray(job.columns) ? job : null;
  } catch {
    return null;
  }
}
