// The blocks every form is built from: a titled block, one that folds away when most records leave
// it alone, and a long form shown a part at a time.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Store, Truck } from 'lucide-react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { FormSection, SectionedForm } from './page.tsx';

afterEach(cleanup);

describe('FormSection', () => {
  it('shows its title, what it is for and its fields', () => {
    render(
      <FormSection title="قیمت‌ها" description="قیمت فروش در صندوق">
        <input aria-label="قیمت" />
      </FormSection>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'قیمت‌ها' })).toBeTruthy();
    expect(screen.getByText('قیمت فروش در صندوق')).toBeTruthy();
    expect(screen.getByLabelText('قیمت')).toBeTruthy();
  });

  it('folds a block most records leave alone, and opens it with a click', async () => {
    render(
      <FormSection title="کالای وزنی" optional>
        <input aria-label="شماره ترازو" />
      </FormSection>,
    );
    const toggle = screen.getByRole('button', { name: 'کالای وزنی' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('شماره ترازو')).toBeNull();
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('شماره ترازو')).toBeTruthy();
  });

  it('starts open when the record uses it, and opens when a field in it fails', () => {
    render(
      <FormSection title="کالای وزنی" optional="open">
        <input aria-label="شماره ترازو" />
      </FormSection>,
    );
    expect(screen.getByLabelText('شماره ترازو')).toBeTruthy();
    cleanup();
    const { rerender: again } = render(
      <FormSection title="واحدها" optional>
        <input aria-label="ضریب" />
      </FormSection>,
    );
    expect(screen.queryByLabelText('ضریب')).toBeNull();
    again(
      <FormSection title="واحدها" optional error>
        <input aria-label="ضریب" />
      </FormSection>,
    );
    expect(screen.getByLabelText('ضریب')).toBeTruthy();
  });
});

describe('SectionedForm', () => {
  const form = (shownDelivery = true) => (
    <MemoryRouter>
      <SectionedForm
        label="بخش‌ها"
        parts={[
          { id: 'a', label: 'فروشگاه', icon: <Store />, description: 'نام و نشانی', content: <p>بخش اول</p> },
          {
            id: 'b',
            label: 'ارسال',
            icon: <Truck />,
            description: 'محله‌ها',
            shown: shownDelivery,
            content: <FormSection title="محله‌ها">x</FormSection>,
          },
        ]}
      />
    </MemoryRouter>
  );

  it('titles a block inside a part one level down, under the part’s own title', async () => {
    render(form());
    await userEvent.click(screen.getByRole('tab', { name: 'ارسال' }));
    expect(screen.getByRole('heading', { level: 2, name: 'ارسال' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'محله‌ها' })).toBeTruthy();
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('part-tab-b');
  });

  it('leaves out a part that is switched off', () => {
    render(form(false));
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['فروشگاه']);
  });
});
