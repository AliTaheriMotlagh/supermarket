// «باز کردن فایل اکسل» as a user works it: open a file from the computer, edit a cell, undo, find,
// sort, save it again as Excel, and be asked before leaving with unsaved changes.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Link, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '#ui/index.ts';
import { handOff } from '../lib/handoff.ts';
import { readTableBytes } from '../lib/table-file.ts';
import { FilesPage } from './files.tsx';

vi.mock('../lib/session.tsx', () => ({
  useSession: () => ({ can: (p: string) => p === 'catalog.write' }),
}));

const saved: { name: string; bytes: Uint8Array }[] = [];
vi.mock('../lib/export.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/export.ts')>()),
  download: (f: { name: string; bytes: Uint8Array }) => saved.push(f),
}));

const csv = '\ufeffکد,نام کالا,قیمت\n1,شیر,25000\n2,ماست,40000\n3,پنیر,90000\n';

function open() {
  const router = createMemoryRouter(
    [
      {
        path: '/files',
        element: (
          <FeedbackProvider>
            <Link to="/elsewhere">جای دیگر</Link>
            <FilesPage />
          </FeedbackProvider>
        ),
      },
      { path: '/elsewhere', element: <p>صفحه دیگر</p> },
      { path: '/products/import', element: <p>ورود کالا</p> },
    ],
    { initialEntries: ['/files'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function openCsv() {
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File([csv], 'کالاها.csv', { type: 'text/csv' });
  await userEvent.upload(input, file);
  await screen.findByRole('grid', { name: 'جدول کالاها' });
}

const cellText = (row: number, col: number) =>
  within(screen.getByRole('grid')).getAllByRole('row')[row + 1]!.querySelectorAll('[role=gridcell]')[col]!
    .textContent;

beforeEach(() => {
  saved.length = 0;
});
afterEach(cleanup);

describe('the file viewer', () => {
  it('opens a CSV from the computer, with its first row as column names', async () => {
    open();
    expect(screen.getByRole('heading', { name: 'باز کردن فایل اکسل' })).toBeTruthy();
    await openCsv();
    expect(screen.getByRole('columnheader', { name: /نام کالا/ })).toBeTruthy();
    expect(cellText(0, 1)).toBe('شیر');
    expect(screen.getByText(/۱ برگه · ۳ ردیف/)).toBeTruthy();
  });

  it('edits a cell from the keyboard, and undoes it', async () => {
    open();
    await openCsv();
    const grid = screen.getByRole('grid');
    grid.focus();
    // The selection starts on the first data cell; Enter opens it for editing.
    fireEvent.keyDown(grid, { key: 'Enter' });
    const editor = await screen.findByRole('textbox', { name: /^خانه / });
    await userEvent.clear(editor);
    await userEvent.type(editor, '7{Enter}');
    expect(cellText(0, 0)).toBe('۷');
    expect(screen.getByText('ذخیره نشده')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'برگرداندن (Ctrl+Z)' }));
    expect(cellText(0, 0)).toBe('۱');
  });

  it('finds rows without changing the file, and sorts a column as a change', async () => {
    open();
    await openCsv();
    await userEvent.type(screen.getByRole('searchbox'), 'ماست');
    expect(await screen.findByText('۱ ردیف از ۳ پیدا شد')).toBeTruthy();
    expect(screen.queryByText('ذخیره نشده')).toBeNull();
    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.click(screen.getByRole('button', { name: 'مرتب‌سازی قیمت' }));
    await userEvent.click(screen.getByRole('button', { name: 'مرتب‌سازی قیمت' }));
    expect(cellText(0, 1)).toBe('پنیر');
    expect(screen.getByRole('columnheader', { name: /قیمت/ }).getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByText('ذخیره نشده')).toBeTruthy();
  });

  it('saves the sheet as an Excel file that reads back the same', async () => {
    open();
    await openCsv();
    await userEvent.click(screen.getByRole('button', { name: /ذخیره اکسل/ }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('کالاها.xlsx');
    const back = await readTableBytes(saved[0]!.bytes, 'کالاها.xlsx');
    expect(back.rows).toEqual([
      ['کد', 'نام کالا', 'قیمت'],
      ['1', 'شیر', '25000'],
      ['2', 'ماست', '40000'],
      ['3', 'پنیر', '90000'],
    ]);
  });

  it('asks before leaving with unsaved changes, and stays when told to', async () => {
    const router = open();
    await openCsv();
    await userEvent.click(screen.getByRole('button', { name: 'مرتب‌سازی قیمت' }));
    await userEvent.click(screen.getByRole('link', { name: 'جای دیگر' }));
    const ask = await screen.findByRole('dialog');
    expect(within(ask).getByText(/تغییرهای فایل از دست می‌رود/)).toBeTruthy();
    await userEvent.click(within(ask).getByRole('button', { name: 'انصراف' }));
    expect(router.state.location.pathname).toBe('/files');
  });

  it('shows a workbook handed over by the export dialog, and sends a sheet on to the product import', async () => {
    handOff({
      to: 'viewer',
      book: {
        name: 'کالاها',
        sheets: [
          {
            name: 'کالاها',
            header: true,
            rows: [
              ['کد', 'نام'],
              ['01', 'شیر'],
            ],
          },
        ],
      },
    });
    const router = open();
    await screen.findByRole('grid', { name: 'جدول کالاها' });
    await userEvent.click(screen.getByRole('button', { name: 'ورود کالا' }));
    expect(router.state.location.pathname).toBe('/products/import');
  });

  it('refuses an old .xls file with a Persian message', async () => {
    open();
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    await userEvent.upload(input, new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], 'old.xls'));
    expect(await screen.findByText(/فایل اکسل قدیمی/)).toBeTruthy();
  });
});
