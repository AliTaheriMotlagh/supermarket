import { describe, expect, it } from 'vitest';
import { fillRest, newDraft, type PayContext, payAllBy, settle, startSplit } from './payment.ts';

const ok: PayContext = { canCredit: true, hasCustomer: true, bankLinked: true };

describe('one method for the whole amount', () => {
  it('cash: exact by default, change when more is handed over', () => {
    expect(settle(150_000, newDraft(), ok)).toMatchObject({
      cash: 150_000,
      tendered: 150_000,
      change: 0,
      payments: [{ method: 'cash', amount: 150_000 }],
      problem: null,
    });
    const paid = settle(150_000, { ...newDraft(), tendered: 200_000 }, ok);
    expect(paid.change).toBe(50_000);
    expect(paid.problem).toBeNull();
  });

  it('too little cash names the shortfall', () => {
    const s = settle(150_000, { ...newDraft(), tendered: 100_000 }, ok);
    expect(s.shortfall).toBe(50_000);
    expect(s.problem).toBe('مبلغ دریافتی نقد ۵,۰۰۰ تومان کم است');
  });

  it('switching to the card reader drops the cash typed for the old choice', () => {
    const d = payAllBy({ ...newDraft(), tendered: 1_000 }, 'card');
    const s = settle(150_000, d, ok);
    expect(s).toMatchObject({ card: 150_000, cash: 0, tendered: 0, change: 0, problem: null });
    expect(s.payments).toEqual([{ method: 'card', amount: 150_000 }]);
  });

  it('a card reference typed by hand goes with the card payment', () => {
    const s = settle(90_000, { ...payAllBy(newDraft(), 'card'), cardRef: ' 123456 ' }, ok);
    expect(s.payments).toEqual([{ method: 'card', amount: 90_000, reference: '123456' }]);
  });

  it('credit needs a customer and the permission', () => {
    const d = payAllBy(newDraft(), 'credit');
    expect(settle(50_000, d, { ...ok, hasCustomer: false }).problem).toBe(
      'برای فروش نسیه، مشتری را انتخاب کنید',
    );
    expect(settle(50_000, d, { ...ok, canCredit: false }).problem).toBe('اجازه فروش نسیه ندارید');
    expect(settle(50_000, d, ok).problem).toBeNull();
  });

  it('card and card-to-card need the register’s bank account', () => {
    expect(settle(50_000, payAllBy(newDraft(), 'transfer'), { ...ok, bankLinked: false }).problem).toMatch(
      /حساب بانکی/,
    );
    // Cash does not.
    expect(settle(50_000, newDraft(), { ...ok, bankLinked: false }).problem).toBeNull();
  });
});

describe('a split payment', () => {
  it('starts from the single choice and lets cash take the rest', () => {
    const d = startSplit(150_000, payAllBy(newDraft(), 'card'));
    expect(d).toMatchObject({ split: true, card: 150_000 });
    const s = settle(150_000, { ...d, card: 100_000 }, ok);
    expect(s).toMatchObject({ card: 100_000, cash: 50_000, tendered: 50_000, problem: null });
    expect(s.payments).toEqual([
      { method: 'cash', amount: 50_000 },
      { method: 'card', amount: 100_000 },
    ]);
  });

  it('more than the total is refused', () => {
    const s = settle(100_000, { ...startSplit(100_000, newDraft()), card: 80_000, transfer: 30_000 }, ok);
    expect(s.problem).toBe('جمع پرداخت‌ها ۱,۰۰۰ تومان از مبلغ فاکتور بیشتر است');
  });

  it('«the rest» puts what cash would take on another method', () => {
    const d = fillRest(150_000, { ...startSplit(150_000, newDraft()), card: 100_000 }, 'credit');
    expect(settle(150_000, d, ok)).toMatchObject({ card: 100_000, credit: 50_000, cash: 0, problem: null });
  });
});
