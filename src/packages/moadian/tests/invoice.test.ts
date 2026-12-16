import { describe, expect, it } from 'vitest';
import { buildInvoice, parseTaxId, TaxInvoiceError, type TaxLine, taxId } from '../invoice.ts';

const DAY = 86_400_000;

describe('tax id (شماره منحصربه‌فرد مالیاتی)', () => {
  it('matches the official vectors of RC_DCPS.SN_V1.3 appendix 1', () => {
    expect(taxId('DEF5GH', 18463 * DAY, 12)).toBe('DEF5GH0481F000000000C2');
    expect(taxId('DEF5GH', 18463 * DAY, 8173)).toBe('DEF5GH0481F0000001FED8');
    expect(taxId('DEF5GH', 18463 * DAY, 2572613409)).toBe('DEF5GH0481F009956F7211');
  });
  it('matches the invoice example of the connection guide RC_TICS.IS_v1.3', () => {
    expect(taxId('A11216', 1683997837988, 49321217)).toBe('A1121604C220002F095011');
  });
  it('uses the UTC day of the invoice time', () => {
    expect(taxId('A11216', Date.parse('2023-05-01T00:00:00Z'), 1)).toBe('A1121604C1600000000019');
    expect(taxId('A11216', Date.parse('2023-04-30T23:59:59Z'), 1).slice(6, 11)).toBe('04C15');
  });
  it('validates tax ids accepted by the live system and rejects a wrong check digit', () => {
    expect(parseTaxId('A41XRD050B1006A5E4C549')?.valid).toBe(true);
    expect(parseTaxId('A2HP31050B0006A607FE94')?.valid).toBe(true);
    expect(parseTaxId('DEF5GH0481F000000000C7')?.valid).toBe(false);
    expect(parseTaxId('DEF5GH0481F000000000C2')).toEqual({
      memoryId: 'DEF5GH',
      days: 18463,
      serial: 12,
      valid: true,
    });
  });
});

const line = (over: Partial<TaxLine> = {}): TaxLine => ({
  sstid: '2710000138624',
  name: 'سرسیلندر',
  mu: '164',
  qty: 2000,
  grossEx: 20000,
  discountEx: 500,
  vatRateBp: 900,
  ...over,
});
const base = {
  memoryId: 'A11216',
  tins: '14003778990',
  serial: 49321217,
  at: 1683997837988,
  subject: 1 as const,
};

describe('invoice', () => {
  it('reproduces the example invoice of the connection guide', () => {
    const inv = buildInvoice({
      ...base,
      type: 1,
      buyer: { tob: 2, bid: '10100302746', tinb: '10100302746' },
      settlement: 2,
      lines: [line()],
    });
    expect(JSON.parse(inv.json)).toEqual({
      header: {
        taxid: 'A1121604C220002F095011',
        inno: '49321217',
        indatim: 1683997837988,
        inty: 1,
        inp: 1,
        ins: 1,
        tins: '14003778990',
        tob: 2,
        bid: '10100302746',
        tinb: '10100302746',
        tprdis: 20000,
        tdis: 500,
        tadis: 19500,
        tvam: 1755,
        todam: 0,
        tbill: 21255,
        setm: 2,
      },
      body: [
        {
          sstid: '2710000138624',
          sstt: 'سرسیلندر',
          mu: '164',
          am: 2,
          fee: 10000,
          prdis: 20000,
          dis: 500,
          adis: 19500,
          vra: 9,
          vam: 1755,
          tsstam: 21255,
        },
      ],
      payments: [],
    });
  });
  it('truncates VAT and keeps truncate(am × fee) equal to the line amount for weighed goods', () => {
    const inv = buildInvoice({
      ...base,
      type: 2,
      lines: [
        line({ qty: 350, grossEx: 47273, discountEx: 0, vatRateBp: 1000 }),
        line({ qty: 1000, grossEx: 99999, discountEx: 0, vatRateBp: 1000 }),
      ],
    });
    const body = JSON.parse(inv.json).body as { am: number; vam: number }[];
    const fee = /"fee":([\d.]+)/.exec(inv.json)![1]!;
    const [int, frac = ''] = fee.split('.');
    const fee8 = BigInt(int!) * 100_000_000n + BigInt(frac.padEnd(8, '0'));
    expect((350n * fee8) / (1000n * 100_000_000n)).toBe(47273n);
    expect(body.map((l) => l.vam)).toEqual([4727, 9999]);
    expect(JSON.parse(inv.json).header.setm).toBeUndefined();
  });
  it('a cancellation refers to the original and carries no lines', () => {
    const inv = buildInvoice({
      ...base,
      serial: 2,
      type: 2,
      subject: 3,
      irtaxid: 'A1121604C220002F095011',
      lines: [],
    });
    const json = JSON.parse(inv.json);
    expect(json.header).toMatchObject({ ins: 3, irtaxid: 'A1121604C220002F095011' });
    expect(json.header.inty).toBeUndefined();
    expect(json.body).toEqual([]);
  });
  it('lists in Persian everything missing before anything is sent', () => {
    expect(() =>
      buildInvoice({
        ...base,
        memoryId: 'X',
        tins: '',
        type: 2,
        lines: [line({ sstid: null, name: 'شیر' })],
      }),
    ).toThrow(TaxInvoiceError);
    try {
      buildInvoice({ ...base, tins: '', type: 2, subject: 4, lines: [line({ sstid: '123', name: 'شیر' })] });
    } catch (e) {
      expect((e as TaxInvoiceError).problems).toEqual([
        'شماره اقتصادی فروشگاه (۱۱ یا ۱۴ رقم) در تنظیمات ثبت نشده است',
        'شماره مالیاتی صورتحساب مرجع مشخص نیست',
        'شناسه ۱۳ رقمی کالا/خدمت برای «شیر» ثبت نشده است',
      ]);
    }
  });
});
