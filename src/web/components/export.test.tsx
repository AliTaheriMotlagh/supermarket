// The export dialog: columns ticked off and moved by keyboard or touch, Rial instead of Toman, and the
// file that downloads holds exactly that; the choices are there again next time. The same list also
// goes to the print view (as it prints) and to the file viewer.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '#ui/index.ts';
import { takeBook } from '../lib/handoff.ts';
import { readTableJob } from '../lib/print-job.ts';
import { readTableBytes } from '../lib/table-file.ts';
import { ExportButton, type ExportColumn } from './export.tsx';

type Row = { code: string; name: string; price: number };
const columns: ExportColumn<Row>[] = [
  { key: 'code', header: 'کد', value: (r) => r.code },
  { key: 'name', header: 'نام کالا', value: (r) => r.name },
  { key: 'price', header: 'قیمت', kind: 'money', value: (r) => r.price },
];
const rows: Row[] = [
  { code: '01', name: 'شیر', price: 250_000 },
  { code: '02', name: 'ماست', price: 400_000 },
];

let blobs: Blob[] = [];
beforeEach(() => {
  blobs = [];
  localStorage.clear();
  URL.createObjectURL = vi.fn((b: Blob) => {
    blobs.push(b);
    return 'blob:test';
  });
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
});
afterEach(cleanup);

/** What the file viewer was given, as the stand-in viewer below found it. */
let viewed: ReturnType<typeof takeBook> = null;
function Viewer() {
  viewed ??= takeBook();
  return <h1>نمایش فایل</h1>;
}

const ui = (r: Row[] | (() => Promise<Row[]>) = rows) =>
  render(
    <FeedbackProvider>
      <RouterProvider
        router={createMemoryRouter([
          { path: '/', element: <ExportButton name="کالاها" columns={columns} rows={r} /> },
          { path: '/files', element: <Viewer /> },
        ])}
      />
    </FeedbackProvider>,
  );

async function downloaded(): Promise<string[][]> {
  await waitFor(() => expect(blobs).toHaveLength(1));
  return (await readTableBytes(new Uint8Array(await blobs[0]!.arrayBuffer()), 'x.xlsx')).rows;
}

describe('export dialog', () => {
  it('downloads the chosen columns, in the chosen order, in Rial', async () => {
    ui();
    await userEvent.click(screen.getByRole('button', { name: 'خروجی اکسل' }));
    expect(screen.getByText('۲ ردیف، همان‌طور که روی صفحه فیلتر شده')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: 'کد' }));
    await userEvent.click(screen.getByRole('button', { name: 'بالاتر بردن قیمت' }));
    await userEvent.click(screen.getByRole('radio', { name: 'ریال' }));
    await userEvent.click(screen.getByRole('button', { name: 'دریافت فایل' }));
    expect(await downloaded()).toEqual([
      ['قیمت (ریال)', 'نام کالا'],
      ['250000', 'شیر'],
      ['400000', 'ماست'],
      ['650000', ''],
    ]);
  });

  it('starts from the last choices for the same list', async () => {
    ui();
    await userEvent.click(screen.getByRole('button', { name: 'خروجی اکسل' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'کد' }));
    await userEvent.click(screen.getByRole('switch', { name: 'سطر جمع در پایان' }));
    await userEvent.click(screen.getByRole('button', { name: 'دریافت فایل' }));
    await downloaded();
    cleanup();
    ui();
    await userEvent.click(screen.getByRole('button', { name: 'خروجی اکسل' }));
    expect((screen.getByRole('checkbox', { name: 'کد' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole('switch', { name: 'سطر جمع در پایان' }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });

  it('fetches every row of a long list before writing, and refuses an export with no columns', async () => {
    const fetchAll = vi.fn(async () => rows);
    ui(fetchAll);
    await userEvent.click(screen.getByRole('button', { name: 'خروجی اکسل' }));
    await userEvent.click(screen.getByRole('button', { name: 'هیچ‌کدام' }));
    expect((screen.getByRole('button', { name: 'دریافت فایل' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'همه' }));
    await userEvent.click(screen.getByRole('button', { name: 'دریافت فایل' }));
    const file = await downloaded();
    expect(fetchAll).toHaveBeenCalledOnce();
    expect(file[0]).toEqual(['کد', 'نام کالا', 'قیمت (تومان)']);
    expect(file[1]).toEqual(['01', 'شیر', '25000']);
  });

  it('prints the list as it shows on paper, across the page when it is wide, and opens the print view', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    ui();
    await userEvent.click(screen.getByRole('button', { name: 'خروجی اکسل' }));
    await userEvent.click(screen.getByRole('radio', { name: 'چاپ یا PDF' }));
    expect(screen.queryByRole('textbox', { name: 'نام فایل' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'ایستاده' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByRole('radio', { name: 'خوابیده' }));
    await userEvent.click(screen.getByRole('button', { name: 'چاپ' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('/print/table', '_blank', 'noopener'));
    expect(readTableJob()).toEqual({
      title: 'کالاها',
      subtitle: '۲ ردیف',
      columns: [
        { header: 'کد', numeric: false },
        { header: 'نام کالا', numeric: false },
        { header: 'قیمت (تومان)', numeric: true },
      ],
      rows: [
        ['۰۱', 'شیر', '۲۵,۰۰۰'],
        ['۰۲', 'ماست', '۴۰,۰۰۰'],
      ],
      totals: ['جمع', '', '۶۵,۰۰۰'],
      orientation: 'landscape',
    });
    open.mockRestore();
  });

  it('opens the list in the file viewer, for a computer without Excel', async () => {
    viewed = null;
    ui();
    await userEvent.click(screen.getByRole('button', { name: 'خروجی اکسل' }));
    await userEvent.click(screen.getByRole('radio', { name: 'نمایش در برنامه' }));
    await userEvent.click(screen.getByRole('button', { name: 'نمایش' }));
    await screen.findByRole('heading', { name: 'نمایش فایل' });
    const book = viewed as ReturnType<typeof takeBook>;
    expect(book?.sheets).toEqual([
      {
        name: 'کالاها',
        header: true,
        rows: [
          ['کد', 'نام کالا', 'قیمت (تومان)'],
          ['01', 'شیر', 25_000],
          ['02', 'ماست', 40_000],
        ],
      },
    ]);
    expect(blobs).toHaveLength(0);
  });
});
