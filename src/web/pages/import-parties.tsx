// Customers and suppliers from a file: another program's list, with their balances.
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { PartyImportResult } from '#contracts/parties.ts';
import { Amount, Checkbox, EmptyState, Field, fa, Select } from '#ui/index.ts';
import { type ImportField, type ImportRow, ImportWizard } from '../components/import-wizard.tsx';
import { useSession } from '../lib/session.tsx';

export const PARTY_FIELDS: ImportField[] = [
  {
    key: 'name',
    label: 'نام',
    kind: 'text',
    names: [
      'نام و نام خانوادگی',
      'نام شخص',
      'نام مشتری',
      'نام طرف حساب',
      'طرف حساب',
      'نام فروشگاه',
      'عنوان',
      'نام',
      'name',
      'customer',
    ],
  },
  { key: 'code', label: 'کد', kind: 'text', names: ['کد مشتری', 'کد شخص', 'کد طرف حساب', 'کد', 'code'] },
  {
    key: 'mobile',
    label: 'موبایل',
    kind: 'text',
    names: ['موبایل', 'تلفن همراه', 'همراه', 'mobile', 'cell'],
    looksLike: /^(\+98|0098|0)?9\d{9}$/,
  },
  { key: 'phone', label: 'تلفن', kind: 'text', names: ['تلفن ثابت', 'تلفن', 'phone', 'tel'] },
  {
    key: 'nationalId',
    label: 'کد ملی / شناسه ملی',
    kind: 'text',
    names: ['کد ملی', 'شناسه ملی', 'national id', 'کدملی'],
  },
  { key: 'economicCode', label: 'کد اقتصادی', kind: 'text', names: ['کد اقتصادی', 'economic code'] },
  {
    key: 'kind',
    label: 'حقیقی یا حقوقی',
    kind: 'kind',
    names: ['حقیقی یا حقوقی', 'نوع شخص', 'حقیقی حقوقی', 'نوع', 'type'],
    hint: 'خالی: از روی نام حدس زده می‌شود',
  },
  { key: 'address', label: 'نشانی', kind: 'text', names: ['نشانی', 'آدرس', 'address'] },
  { key: 'postalCode', label: 'کد پستی', kind: 'text', names: ['کد پستی', 'postal code', 'zip'] },
  {
    key: 'creditLimit',
    label: 'سقف اعتبار',
    kind: 'money',
    names: ['سقف اعتبار', 'سقف خرید نسیه', 'اعتبار', 'credit limit'],
  },
  { key: 'balance', label: 'مانده', kind: 'signed', names: ['مانده حساب', 'مانده', 'balance'] },
  { key: 'debit', label: 'بدهکار', kind: 'money', names: ['بدهکار', 'بدهی', 'debit'] },
  { key: 'credit', label: 'بستانکار', kind: 'money', names: ['بستانکار', 'طلب', 'credit'] },
  { key: 'note', label: 'توضیح', kind: 'text', names: ['توضیحات', 'توضیح', 'یادداشت', 'note'] },
];

const SAMPLE = [
  ['نام', 'کد', 'موبایل', 'کد ملی', 'نشانی', 'سقف اعتبار', 'بدهکار', 'بستانکار'],
  ['بقالی حسینی', '1001', '09121234567', '', 'تهران، خیابان آزادی', '20000000', '1500000', ''],
  ['شرکت پخش البرز', '2001', '', '', '', '', '', '40000000'],
];

export function ImportPartiesPage() {
  const { can } = useSession();
  const suppliers = useSearchParams()[0].get('role') === 'supplier';
  const [roles, setRoles] = useState({ isCustomer: !suppliers, isSupplier: suppliers });
  /** A single «مانده» column: is a positive number what they owe the store? Suppliers' lists usually
   * show what the store owes them. */
  const [positiveOwes, setPositiveOwes] = useState(!suppliers);
  const [balances, setBalances] = useState(true);
  const transform = useCallback(
    (row: ImportRow) => {
      const debit = (row.debit as number | undefined) ?? 0;
      const credit = (row.credit as number | undefined) ?? 0;
      const signed = (row.balance as number | undefined) ?? 0;
      delete row.debit;
      delete row.credit;
      const balance = (positiveOwes ? signed : -signed) + debit - credit;
      if (balances && balance) row.balance = balance;
      else delete row.balance;
      return row;
    },
    [positiveOwes, balances],
  );
  if (!can('parties.write')) return <EmptyState title="دسترسی به ورود اشخاص ندارید" />;
  const mayPostBalances = can('accounting.write');
  return (
    <ImportWizard<PartyImportResult>
      title="ورود مشتریان و تأمین‌کنندگان از فایل"
      subtitle="از اکسل یا خروجی برنامه‌های دیگر؛ شخص موجود با کد، کد ملی، موبایل یا نام پیدا و به‌روز می‌شود"
      back={{ to: '/parties', label: 'اشخاص' }}
      fields={PARTY_FIELDS}
      required={['name']}
      sample={SAMPLE}
      endpoint="/parties/import"
      transform={transform}
      body={() => roles}
      ready={roles.isCustomer || roles.isSupplier}
      options={(map) => {
        const hasBalance = map.balance !== undefined || map.debit !== undefined || map.credit !== undefined;
        return (
          <div className="mt-4 flex flex-col gap-3 rounded-lg bg-surface-2 p-3">
            <div className="flex flex-wrap gap-6">
              <span className="text-sm font-medium">اشخاص این فایل:</span>
              <Checkbox
                label="مشتری"
                checked={roles.isCustomer}
                onChange={(v) => setRoles((r) => ({ ...r, isCustomer: v }))}
              />
              <Checkbox
                label="تأمین‌کننده"
                checked={roles.isSupplier}
                onChange={(v) => setRoles((r) => ({ ...r, isSupplier: v }))}
              />
            </div>
            {hasBalance && (
              <div className="flex flex-wrap items-end gap-4">
                <Checkbox
                  label="مانده‌ها را به‌عنوان مانده اول دوره ثبت کن"
                  hint={
                    mayPostBalances
                      ? 'فقط برای اشخاص تازه، در یک سند افتتاحیه؛ مانده اشخاص موجود دست نمی‌خورد'
                      : 'ثبت مانده نیاز به دسترسی حسابداری دارد'
                  }
                  checked={balances && mayPostBalances}
                  disabled={!mayPostBalances}
                  onChange={setBalances}
                />
                {map.balance !== undefined && balances && mayPostBalances && (
                  <Field label="عدد مثبت در ستون مانده یعنی" className="w-64">
                    {(id) => (
                      <Select
                        id={id}
                        value={positiveOwes ? 'd' : 'c'}
                        onChange={(e) => setPositiveOwes(e.target.value === 'd')}
                      >
                        <option value="d">بدهکار (او به ما بدهکار است)</option>
                        <option value="c">بستانکار (ما به او بدهکاریم)</option>
                      </Select>
                    )}
                  </Field>
                )}
              </div>
            )}
          </div>
        );
      }}
      preview={[
        {
          key: 'name',
          header: 'نام',
          cell: (r) => (r.name as string) ?? <span className="text-ink-3">—</span>,
        },
        { key: 'code', header: 'کد', cell: (r) => <span className="num">{String(r.code ?? '')}</span> },
        {
          key: 'mobile',
          header: 'موبایل',
          cell: (r) => <span className="num">{String(r.mobile ?? '')}</span>,
        },
        { key: 'address', header: 'نشانی', cell: (r) => String(r.address ?? '') },
        {
          key: 'balance',
          header: 'مانده',
          align: 'end',
          cell: (r) =>
            typeof r.balance === 'number' ? (
              <span>
                <Amount rial={Math.abs(r.balance)} />{' '}
                <span className="text-xs text-ink-3">{r.balance > 0 ? 'بدهکار' : 'بستانکار'}</span>
              </span>
            ) : (
              ''
            ),
        },
      ]}
      summary={(r) =>
        `${fa(r.created)} شخص تازه، ${fa(r.updated)} به‌روزرسانی${r.balances ? `، ${fa(r.balances)} مانده اول دوره` : ''}`
      }
    />
  );
}
