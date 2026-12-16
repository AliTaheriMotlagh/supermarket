// Which column of a file is which: by heading, then by what the cells hold.
import { describe, expect, it } from 'vitest';
import { guessColumns, type ImportField } from './import-wizard.tsx';

const fields: ImportField[] = [
  { key: 'name', label: 'نام', kind: 'text', names: ['نام مشتری', 'نام'] },
  { key: 'code', label: 'کد', kind: 'text', names: ['کد'] },
  { key: 'mobile', label: 'موبایل', kind: 'text', names: ['موبایل'], looksLike: /^(\+98|0)?9\d{9}$/ },
  { key: 'balance', label: 'مانده', kind: 'signed', names: ['مانده حساب', 'مانده'] },
];

describe('guessing columns', () => {
  it('reads headings whatever their letters, spacing and order', () => {
    expect(guessColumns(fields, ['مانده', 'كد', 'نام  مشتري', 'تلفن همراه'], [])).toEqual({
      balance: 0,
      code: 1,
      name: 2,
    });
  });

  it('an exact heading wins over one that only contains the name', () => {
    expect(guessColumns(fields, ['نام پدر', 'نام'], [])).toEqual({ name: 1 });
  });

  it('a column without a known heading is recognised by its cells', () => {
    const body = [
      ['علی', '۰۹۱۲۱۲۳۴۵۶۷'],
      ['رضا', '0935 123 4567'],
      ['مریم', ''],
    ];
    expect(guessColumns(fields, ['ستون ۱', 'ستون ۲'], body)).toEqual({ mobile: 1 });
    // Also when the file has no heading row at all.
    expect(guessColumns(fields, [], body)).toEqual({ mobile: 1 });
  });
});

describe('our own export comes back in', () => {
  it('every column of the products export is recognised by its heading', async () => {
    const { PRODUCT_FIELDS } = await import('../pages/import-products.tsx');
    const header = [
      'کد کالا',
      'نام کالا',
      'بارکد',
      'گروه',
      'برند',
      'واحد',
      'قیمت فروش',
      'قیمت عمده',
      'قیمت مصرف‌کننده',
      'قیمت خرید',
      'موجودی',
      'شناسه کالا',
      'معاف',
    ];
    expect(guessColumns(PRODUCT_FIELDS, header, [])).toEqual({
      code: 0,
      name: 1,
      barcode: 2,
      category: 3,
      brand: 4,
      unit: 5,
      salePrice: 6,
      wholesalePrice: 7,
      consumerPrice: 8,
      purchasePrice: 9,
      qty: 10,
      taxId: 11,
      vatExempt: 12,
    });
  });

  it('every column of the parties export is recognised by its heading', async () => {
    const { PARTY_FIELDS } = await import('../pages/import-parties.tsx');
    const header = [
      'کد',
      'نام',
      'حقیقی یا حقوقی',
      'موبایل',
      'تلفن',
      'کد ملی',
      'کد اقتصادی',
      'نشانی',
      'کد پستی',
      'سقف اعتبار',
      'بدهکار',
      'بستانکار',
    ];
    expect(guessColumns(PARTY_FIELDS, header, [])).toEqual({
      code: 0,
      name: 1,
      kind: 2,
      mobile: 3,
      phone: 4,
      nationalId: 5,
      economicCode: 6,
      address: 7,
      postalCode: 8,
      creditLimit: 9,
      debit: 10,
      credit: 11,
    });
  });
});
