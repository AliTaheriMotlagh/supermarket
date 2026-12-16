// Behaviour of the design-system components a user types into or reads amounts from.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Amount, DataTable, DateInput, Dialog, MoneyInput, PercentInput, QtyInput } from '../index.ts';

afterEach(cleanup);

// jsdom has <dialog> but not its modal methods.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

function Controlled<T>({
  initial,
  render: r,
}: {
  initial: T;
  render: (v: T, set: (v: T) => void) => React.ReactNode;
}) {
  const [v, set] = useState(initial);
  return <>{r(v, set)}</>;
}

describe('Amount', () => {
  it('shows Rial as Toman with Persian digits and Latin commas', () => {
    const { container } = render(<Amount rial={12_500_000} label />);
    expect(container.textContent?.replace(/\s+/g, ' ').trim()).toBe('۱,۲۵۰,۰۰۰ تومان');
  });
  it('marks negatives with a minus sign or parentheses', () => {
    const { container, rerender } = render(<Amount rial={-50_000} />);
    expect(container.textContent).toBe('−۵,۰۰۰');
    rerender(<Amount rial={-50_000} negative="paren" />);
    expect(container.textContent).toBe('(۵,۰۰۰)');
  });
});

describe('MoneyInput', () => {
  it('takes Toman in either digit set, groups it while typing, and reports Rial', async () => {
    const seen: (number | null)[] = [];
    render(
      <Controlled
        initial={null as number | null}
        render={(v, set) => (
          <MoneyInput
            aria-label="مبلغ"
            words
            value={v}
            onChange={(r) => {
              seen.push(r);
              set(r);
            }}
          />
        )}
      />,
    );
    const input = screen.getByLabelText('مبلغ') as HTMLInputElement;
    await userEvent.type(input, '۱250000');
    expect(input.value).toBe('۱,۲۵۰,۰۰۰');
    expect(seen.at(-1)).toBe(12_500_000);
    expect(screen.getByText(/یک میلیون و دویست و پنجاه هزار/)).toBeTruthy();
  });
  it('reports exactly the amount it shows', async () => {
    const onChange = vi.fn();
    render(<MoneyInput aria-label="مبلغ" value={null} onChange={onChange} />);
    const input = screen.getByLabelText('مبلغ') as HTMLInputElement;
    await userEvent.type(input, '12.345');
    expect(input.value).toBe('۱۲٫۳');
    expect(onChange).toHaveBeenLastCalledWith(123);
  });
});

describe('QtyInput', () => {
  it('stores thousandths and keeps up to three decimals', async () => {
    const onChange = vi.fn();
    render(<QtyInput aria-label="مقدار" value={null} onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('مقدار'), '1.25');
    expect(onChange).toHaveBeenLastCalledWith(1250);
  });
  it('a whole unit drops the fraction it does not show', async () => {
    const onChange = vi.fn();
    render(<QtyInput aria-label="مقدار" decimal={false} value={null} onChange={onChange} />);
    const input = screen.getByLabelText('مقدار') as HTMLInputElement;
    await userEvent.click(input);
    await userEvent.paste('2.5');
    expect(input.value).toBe('۲');
    expect(onChange).toHaveBeenLastCalledWith(2000);
  });
});

describe('PercentInput', () => {
  it('stores basis points', async () => {
    const onChange = vi.fn();
    render(<PercentInput aria-label="درصد" value={null} onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('درصد'), '۹.۵');
    expect(onChange).toHaveBeenLastCalledWith(950);
  });
});

describe('DateInput', () => {
  it('reads a typed Jalali date into an ISO date', async () => {
    const onChange = vi.fn();
    render(<DateInput id="d" value={null} onChange={onChange} />);
    const input = screen.getByPlaceholderText('۱۴۰۵/۰۱/۰۱');
    await userEvent.type(input, '1405/9/25');
    await userEvent.tab();
    expect(onChange).toHaveBeenLastCalledWith('2026-12-16');
  });
});

describe('DataTable', () => {
  it('renders rows, a footer, and an empty message', () => {
    const columns = [
      { key: 'n', header: 'نام', cell: (r: { n: string; a: number }) => r.n, footer: 'جمع' },
      {
        key: 'a',
        header: 'مبلغ',
        align: 'end' as const,
        cell: (r: { n: string; a: number }) => <Amount rial={r.a} />,
        footer: <Amount rial={30} />,
      },
    ];
    const { rerender } = render(
      <DataTable
        columns={columns}
        rows={[
          { n: 'شیر', a: 10 },
          { n: 'ماست', a: 20 },
        ]}
        rowKey={(r) => r.n}
      />,
    );
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(within(table).getByText('جمع')).toBeTruthy();
    rerender(<DataTable columns={columns} rows={[]} rowKey={(r) => r.n} empty="خالی" />);
    expect(screen.getByText('خالی')).toBeTruthy();
  });
  it('opens a row with the keyboard', async () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={[{ key: 'n', header: 'نام', cell: (r: { n: string }) => r.n }]}
        rows={[{ n: 'شیر' }]}
        rowKey={(r) => r.n}
        onRowClick={onRowClick}
      />,
    );
    screen.getByText('شیر').closest('tr')!.focus();
    await userEvent.keyboard('{Enter}');
    expect(onRowClick).toHaveBeenCalledWith({ n: 'شیر' });
  });
});

describe('Dialog', () => {
  it('is named by its title and starts in its first field', () => {
    render(
      <Dialog open onClose={() => {}} title="دریافت وجه">
        <input aria-label="اول" />
        <input aria-label="دوم" data-autofocus />
      </Dialog>,
    );
    expect(screen.getByRole('dialog', { name: 'دریافت وجه' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('دوم'));
  });
});
