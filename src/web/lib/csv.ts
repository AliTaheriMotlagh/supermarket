// Excel-friendly CSV export: UTF-8 with a BOM so Persian text opens correctly, CRLF line ends, and
// text that Excel would run as a formula (=, +, -, @) is neutralised (CSV injection).
export type CsvCell = string | number | null | undefined;

export function toCsv(rows: CsvCell[][]): string {
  const cell = (v: CsvCell) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

/** Rial → Toman as a plain number Excel can sum. */
export const toman = (rial: number | null | undefined) =>
  rial === null || rial === undefined ? null : rial / 10;

export function downloadCsv(name: string, rows: CsvCell[][]): void {
  const blob = new Blob(['﻿', toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
