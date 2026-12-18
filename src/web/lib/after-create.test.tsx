// Where a new record leaves the user: their own choice, or the empty form «ذخیره و بعدی» asks for.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { AfterCreate } from '#contracts/preferences.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { PREFERENCES, useAfterCreate, useFreshKey } from './after-create.ts';

afterEach(cleanup);

function Form({ again }: { again?: boolean }) {
  const created = useAfterCreate();
  const key = useFreshKey();
  return (
    <>
      <p data-testid="key">{key}</p>
      <button
        type="button"
        onClick={() =>
          created(
            { noun: 'شخص', name: 'علی رضایی', list: '/parties', open: '/parties/7' },
            again ? 'new' : undefined,
          )
        }
      >
        ذخیره
      </button>
    </>
  );
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function open(afterCreate: AfterCreate, again = false) {
  const qc = new QueryClient();
  qc.setQueryData([PREFERENCES, {}], { work: { afterCreate } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={['/parties/new']}>
          <Routes>
            <Route path="/parties/new" element={<Form again={again} />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

describe('after a new record', () => {
  it('goes back to the list, with a message that opens the new one', async () => {
    open('list');
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره' }));
    expect(screen.getByTestId('where').textContent).toBe('/parties');
    expect(screen.getByText('«علی رضایی» ثبت شد')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'باز کردن' }));
    expect(screen.getByTestId('where').textContent).toBe('/parties/7');
  });

  it('stays on the new record when the user prefers it', async () => {
    open('open');
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره' }));
    expect(screen.getByTestId('where').textContent).toBe('/parties/7');
  });

  it('opens an empty form again for the next one', async () => {
    open('list', true);
    const before = screen.getByTestId('key').textContent;
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره' }));
    expect(screen.queryByTestId('where')).toBeNull();
    expect(screen.getByTestId('key').textContent).not.toBe(before);
    expect(screen.getByText('«علی رضایی» ثبت شد؛ بعدی را وارد کنید')).toBeTruthy();
  });
});
