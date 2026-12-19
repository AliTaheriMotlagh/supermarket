// Behaviour of the design-system components a user types into or reads amounts from.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  Amount,
  DataTable,
  DateInput,
  Dialog,
  MoneyInput,
  PercentInput,
  Picker,
  QtyInput,
  Select,
} from '../index.ts';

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

describe('number fields edit like an accounting app', () => {
  const money = (initial: number | null) => {
    const seen: (number | null)[] = [];
    render(
      <Controlled
        initial={initial}
        render={(v, set) => (
          <MoneyInput
            id="amount"
            aria-label="مبلغ"
            value={v}
            onChange={(r) => {
              seen.push(r);
              set(r);
            }}
          />
        )}
      />,
    );
    return { input: screen.getByLabelText('مبلغ') as HTMLInputElement, seen };
  };

  it('replaces the old amount when typed into, instead of adding to it', async () => {
    const { input, seen } = money(1_000_000);
    expect(input.value).toBe('۱۰۰,۰۰۰');
    await userEvent.click(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]);
    await userEvent.keyboard('25000');
    expect(input.value).toBe('۲۵,۰۰۰');
    expect(seen.at(-1)).toBe(250_000);
  });

  it('enters by Tab with the amount selected too', async () => {
    render(
      <>
        <input aria-label="قبلی" />
        <MoneyInput aria-label="مبلغ" value={50_000} onChange={() => {}} />
      </>,
    );
    await userEvent.click(screen.getByLabelText('قبلی'));
    await userEvent.tab();
    const input = screen.getByLabelText('مبلغ') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]);
  });

  it('corrects one digit in the middle and keeps the caret beside it', async () => {
    const { input, seen } = money(12_345_670);
    await userEvent.click(input);
    // After the 2 of ۱,۲۳۴,۵۶۷: replace it with 9.
    input.setSelectionRange(3, 3);
    await userEvent.keyboard('{Backspace}9');
    expect(input.value).toBe('۱,۹۳۴,۵۶۷');
    expect(input.selectionStart).toBe(3);
    expect(seen.at(-1)).toBe(19_345_670);
  });

  it('removes the digit beside a comma with Backspace or Delete, not just the comma', async () => {
    const { input, seen } = money(12_345_670);
    await userEvent.click(input);
    input.setSelectionRange(2, 2); // just after the first comma
    await userEvent.keyboard('{Backspace}');
    expect(input.value).toBe('۲۳۴,۵۶۷');
    expect(seen.at(-1)).toBe(2_345_670);
    input.setSelectionRange(3, 3); // just before the comma
    await userEvent.keyboard('{Delete}');
    expect(input.value).toBe('۲۳,۴۶۷');
  });

  it('clears to no amount, and keeps the field steady with leading zeros and long numbers', async () => {
    const { input, seen } = money(500_000);
    await userEvent.click(input);
    await userEvent.keyboard('{Backspace}');
    expect(input.value).toBe('');
    expect(seen.at(-1)).toBeNull();
    await userEvent.keyboard('00012');
    expect(input.value).toBe('۱۲');
    await userEvent.keyboard('9'.repeat(20));
    expect(toEnDigitsForTest(input.value).replace(/,/g, '')).toHaveLength(15);
  });

  it('writes the amount in words under the field, and drops them when it is cleared', async () => {
    const { input } = money(null);
    await userEvent.type(input, '2000000');
    expect(screen.getByText('دو میلیون تومان')).toBeTruthy();
    expect(input.getAttribute('aria-describedby')).toBe('amount-words');
    await userEvent.clear(input);
    expect(screen.queryByText(/میلیون/)).toBeNull();
  });

  it('puts the words in a tooltip where there is no room under the field', () => {
    render(<MoneyInput aria-label="مبلغ" words={false} value={25_000_000} onChange={() => {}} />);
    expect(screen.queryByText(/میلیون/)).toBeNull();
    expect(screen.getByLabelText('مبلغ').getAttribute('title')).toBe('دو میلیون و پانصد هزار تومان');
  });

  it('selects a quantity and a percent on entry as well', async () => {
    render(
      <>
        <QtyInput aria-label="مقدار" value={3000} onChange={() => {}} />
        <PercentInput aria-label="درصد" value={900} onChange={() => {}} />
      </>,
    );
    for (const name of ['مقدار', 'درصد']) {
      const input = screen.getByLabelText(name) as HTMLInputElement;
      await userEvent.click(input);
      expect([input.selectionStart, input.selectionEnd], name).toEqual([0, input.value.length]);
    }
  });
});

const toEnDigitsForTest = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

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
  it('steps through the rows with the arrows, Home and End', async () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={[{ key: 'n', header: 'نام', cell: (r: { n: string }) => r.n }]}
        rows={[{ n: 'شیر' }, { n: 'ماست' }, { n: 'پنیر' }]}
        rowKey={(r) => r.n}
        onRowClick={onRowClick}
      />,
    );
    const row = (n: string) => screen.getByText(n).closest('tr');
    row('شیر')!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(row('ماست'));
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(row('پنیر'));
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(row('پنیر'));
    await userEvent.keyboard('{Home}{ArrowUp}');
    expect(document.activeElement).toBe(row('شیر'));
    await userEvent.keyboard(' ');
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
  it('saves with Ctrl+Enter or Ctrl+S: its form, or else its main button', async () => {
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault());
    const { rerender } = render(
      <Dialog open onClose={() => {}} title="واحد">
        <form onSubmit={submit}>
          <input aria-label="نام" />
        </form>
      </Dialog>,
    );
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(submit).toHaveBeenCalledTimes(1);
    const confirm = vi.fn();
    rerender(
      <Dialog
        open
        onClose={() => {}}
        title="واحد"
        footer={
          <button type="button" data-variant="primary" onClick={confirm}>
            تأیید
          </button>
        }
      >
        <input aria-label="نام" />
      </Dialog>,
    );
    screen.getByLabelText('نام').focus();
    await userEvent.keyboard('{Control>}s{/Control}');
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

describe('Select', () => {
  // jsdom lays nothing out; the list only needs to scroll its highlighted option into view.
  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => {};
  });
  const units = (
    <>
      <option value="">انتخاب واحد</option>
      <option value="1">عدد</option>
      <option value="2">کیلوگرم</option>
      <option value="3" disabled>
        بسته (غیرفعال)
      </option>
    </>
  );

  it('stays open and moves with its field when the page scrolls, and closes once the field is out of sight', async () => {
    render(
      <Select aria-label="واحد" value="1" onChange={() => {}}>
        {units}
      </Select>,
    );
    const box = screen.getByRole('combobox', { name: 'واحد' });
    let top = 100;
    box.getBoundingClientRect = () =>
      ({ top, bottom: top + 40, left: 10, right: 210, width: 200, height: 40 }) as DOMRect;
    await userEvent.click(box);
    expect(screen.getByRole('listbox')).toBeTruthy();
    top = 60;
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(screen.getByRole('listbox')).toBeTruthy();
    top = -200;
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('opens on click and reports the picked value as e.target.value, like a native select', async () => {
    const onChange = vi.fn();
    render(
      <Select aria-label="واحد" value="1" onChange={(e) => onChange(e.target.value)}>
        {units}
      </Select>,
    );
    const box = screen.getByRole('combobox', { name: 'واحد' });
    expect(box.textContent).toBe('عدد');
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('option', { name: 'کیلوگرم' }));
    expect(onChange).toHaveBeenCalledWith('2');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('works from the keyboard and skips disabled options', async () => {
    const user = userEvent.setup();
    render(
      <Controlled
        initial="1"
        render={(v, set) => (
          <Select aria-label="واحد" value={v} onChange={(e) => set(e.target.value)}>
            {units}
          </Select>
        )}
      />,
    );
    const box = screen.getByRole('combobox');
    box.focus();
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    // From عدد: down to کیلوگرم, past the disabled بسته, round to the first option, then back.
    expect(box.textContent).toBe('انتخاب واحد');
    await user.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box.textContent).toBe('انتخاب واحد');
  });

  it('long lists get a search that ignores Arabic letters and digit scripts', async () => {
    const onChange = vi.fn();
    const names = ['شیر', 'ماست', 'پنیر', 'کره', 'دوغ', 'خامه', 'کشک', 'بستنی', 'کیک ۱۲ تایی'];
    render(
      <Select aria-label="گروه" value="" onChange={(e) => onChange(e.target.value)}>
        <option value="">همه</option>
        {names.map((n, i) => (
          <option key={n} value={i}>
            {n}
          </option>
        ))}
      </Select>,
    );
    await userEvent.click(screen.getByRole('combobox'));
    await userEvent.type(screen.getByRole('textbox', { name: 'جستجو در فهرست' }), 'كيك 12');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['کیک ۱۲ تایی']);
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('8');
  });
});

describe('Picker', () => {
  const search = async (q: string) =>
    [
      { id: 1, label: 'آقای محمدی' },
      { id: 2, label: 'خانم رضایی' },
    ].filter((o) => o.label.includes(q));

  it('keeps what is typed when the field is left and entered again at once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(
        <>
          <label htmlFor="who">مشتری</label>
          <Picker id="who" selected={null} onPick={() => {}} search={search} />
          <input aria-label="دیگر" />
        </>,
      );
      const box = screen.getByRole('combobox', { name: 'مشتری' });
      // Focus comes and goes (another field on the page took it), then the user types at once.
      box.focus();
      screen.getByRole('textbox', { name: 'دیگر' }).focus();
      box.focus();
      await userEvent.type(box, 'محمدی', { delay: null });
      await vi.advanceTimersByTimeAsync(400);
      expect((box as HTMLInputElement).value).toBe('محمدی');
      expect(await screen.findByRole('option', { name: 'آقای محمدی' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes its list once the field is really left', async () => {
    render(
      <>
        <label htmlFor="who">مشتری</label>
        <Picker id="who" selected={null} onPick={() => {}} search={search} />
        <input aria-label="دیگر" />
      </>,
    );
    await userEvent.type(screen.getByRole('combobox', { name: 'مشتری' }), 'خانم');
    expect(await screen.findByRole('option', { name: 'خانم رضایی' })).toBeTruthy();
    await userEvent.click(screen.getByRole('textbox', { name: 'دیگر' }));
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  });

  it('is worked from the keyboard alone: arrows go round, Tab takes the highlighted match', async () => {
    const onPick = vi.fn();
    render(
      <>
        <label htmlFor="who">مشتری</label>
        <Picker
          id="who"
          selected={null}
          onPick={onPick}
          search={async () => [
            { id: 1, label: 'آقای محمدی' },
            { id: 2, label: 'آقای کریمی' },
          ]}
        />
        <input aria-label="بعدی" />
      </>,
    );
    const box = screen.getByRole('combobox', { name: 'مشتری' });
    await userEvent.type(box, 'آقا');
    await screen.findByRole('option', { name: 'آقای کریمی' });
    await userEvent.keyboard('{ArrowUp}');
    expect(box.getAttribute('aria-activedescendant')).toBe(
      screen.getByRole('option', { name: 'آقای کریمی' }).id,
    );
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'آقای محمدی' }).getAttribute('aria-selected')).toBe('true');
    await userEvent.tab();
    expect(onPick).toHaveBeenCalledWith({ id: 1, label: 'آقای محمدی' });
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'بعدی' }));
  });

  it('says the search failed rather than that nothing was found', async () => {
    render(
      <Picker
        selected={null}
        onPick={() => {}}
        search={async () => {
          throw new Error('offline');
        }}
      />,
    );
    await userEvent.type(screen.getByRole('combobox'), 'محمد');
    expect(await screen.findByText(/جستجو انجام نشد/)).toBeTruthy();
    expect(screen.queryByText('موردی یافت نشد')).toBeNull();
  });
});
