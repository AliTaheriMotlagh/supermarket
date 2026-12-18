// Several products at once: typed row by row or pasted from Excel, checked before anything is written.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '#ui/index.ts';
import { type QuickColumn, QuickRows, rowBody } from './quick-rows.tsx';

const server = vi.hoisted(() => ({
  calls: [] as { rows: Record<string, unknown>[]; dryRun?: boolean }[],
  existing: new Set<string>(),
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    post: async (_path: string, body: { rows: Record<string, unknown>[]; dryRun?: boolean }) => {
      server.calls.push(body);
      const updated = body.rows.filter((r) => server.existing.has(String(r.barcode))).length;
      const errors = body.rows
        .filter((r) => String(r.name).length < 2)
        .map((r) => ({ row: r.row as number, message: 'نام کوتاه است' }));
      return { created: body.rows.length - updated - errors.length, updated, errors, stock: [] };
    },
  },
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
beforeEach(() => {
  server.calls = [];
  server.existing = new Set();
});
afterEach(cleanup);

const COLUMNS: QuickColumn[] = [
  { key: 'name', label: 'نام کالا', required: true },
  { key: 'barcode', label: 'بارکد', kind: 'ltr' },
  { key: 'salePrice', label: 'قیمت فروش', kind: 'toman' },
];

function open(onClose = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FeedbackProvider>
        <QuickRows
          open
          onClose={onClose}
          title="تعریف چند کالا"
          noun="کالا"
          endpoint="/products/import"
          columns={COLUMNS}
        />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return onClose;
}
const cell = (label: string, row: number) =>
  screen.getByRole('textbox', { name: `${label}، ردیف ${new Intl.NumberFormat('fa-IR').format(row)}` });

describe('rowBody', () => {
  it('sends Toman in Rial and says what is wrong in Persian', () => {
    expect(rowBody(COLUMNS, { name: 'شیر', barcode: ' 123 ', salePrice: '۲۵٬۰۰۰' }, 1)).toEqual({
      row: 1,
      name: 'شیر',
      barcode: '123',
      salePrice: 250_000,
    });
    expect(rowBody(COLUMNS, { name: '', barcode: '1', salePrice: '' }, 2)).toBe('نام کالا خالی است');
    expect(rowBody(COLUMNS, { name: 'ماست', barcode: '', salePrice: 'ارزان' }, 3)).toBe(
      'قیمت فروش «ارزان» عدد نیست',
    );
  });
});

describe('QuickRows', () => {
  it('types row after row with Enter and saves them all after a check', async () => {
    const onClose = open();
    await userEvent.type(cell('نام کالا', 1), 'شیر{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(cell('نام کالا', 2)));
    await userEvent.type(cell('نام کالا', 2), 'ماست');
    await userEvent.type(cell('قیمت فروش', 2), '۳۰۰۰۰');
    await userEvent.click(screen.getByRole('button', { name: 'ثبت ۲ کالا' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(server.calls.map((c) => c.dryRun)).toEqual([true, undefined]);
    expect(server.calls[1]!.rows).toEqual([
      { row: 1, name: 'شیر' },
      { row: 2, name: 'ماست', salePrice: 300_000 },
    ]);
    expect(screen.getByText('۲ کالا تازه ثبت شد')).toBeTruthy();
  });

  it('pastes a block from Excel into many rows and columns', async () => {
    open();
    fireEvent.paste(cell('نام کالا', 1), {
      clipboardData: { getData: () => 'شیر\t111\t25000\nماست\t222\t30000\nپنیر\t333\t90000\n' },
    });
    expect((cell('نام کالا', 3) as HTMLInputElement).value).toBe('پنیر');
    expect((cell('قیمت فروش', 2) as HTMLInputElement).value).toBe('30000');
    expect(screen.getByRole('button', { name: 'ثبت ۳ کالا' })).toBeTruthy();
  });

  it('writes nothing while a row has a problem, and asks before changing records already there', async () => {
    const onClose = open();
    await userEvent.type(cell('نام کالا', 1), 'شیر');
    await userEvent.type(cell('قیمت فروش', 1), 'ارزان');
    await userEvent.type(cell('نام کالا', 2), 'م');
    await userEvent.click(screen.getByRole('button', { name: 'ثبت ۲ کالا' }));
    expect(screen.getByText('قیمت فروش «ارزان» عدد نیست')).toBeTruthy();
    expect(server.calls).toHaveLength(0);
    await userEvent.clear(cell('قیمت فروش', 1));
    await userEvent.click(screen.getByRole('button', { name: 'ثبت ۲ کالا' }));
    expect(await screen.findByText('نام کوتاه است')).toBeTruthy();
    expect(server.calls.every((c) => c.dryRun)).toBe(true);

    await userEvent.type(cell('نام کالا', 2), 'است');
    await userEvent.type(cell('بارکد', 2), '999');
    server.existing.add('999');
    await userEvent.click(screen.getByRole('button', { name: 'ثبت ۲ کالا' }));
    await userEvent.click(await screen.findByRole('button', { name: 'ثبت، با به‌روز کردن ۱ مورد' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(server.calls.at(-1)!.dryRun).toBeUndefined();
  });
});
