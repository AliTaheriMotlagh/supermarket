// The arithmetic behind «دریافت وجه» / «پرداخت وجه»: totals, settling a balance, request bodies.
import { describe, expect, it } from 'vitest';
import { TreasuryDocInput } from '#contracts/treasury.ts';
import { fieldErrors } from '../lib/validate.ts';
import {
  balanceAfter,
  type Defaults,
  fillTo,
  methodsFor,
  newRow,
  type Row,
  sayadGroups,
  settleAmount,
  toInput,
  totalOf,
} from './treasury-model.ts';

const d: Defaults = { cashBoxId: 1, bankAccountId: 7, bankName: '' };
const banks = (id: number) => (id === 7 ? 'ملت' : undefined);

describe('rows of a receipt or payment', () => {
  it('start with the usual cash box and bank account', () => {
    expect(newRow('cash', d)).toMatchObject({ method: 'cash', cashBoxId: 1, amount: null });
    expect(newRow('bank', d, 50_000)).toMatchObject({ method: 'bank', bankAccountId: 7, amount: 50_000 });
  });

  it('offers cheques only with a person, and handing one on only when paying', () => {
    expect(methodsFor('receipt', 'party')).toEqual(['cash', 'bank', 'cheque']);
    expect(methodsFor('payment', 'party')).toEqual(['cash', 'bank', 'cheque', 'endorse']);
    expect(methodsFor('payment', 'account')).toEqual(['cash', 'bank']);
    // A store that switched cheques off sees cash and bank only.
    expect(methodsFor('payment', 'party', false)).toEqual(['cash', 'bank']);
  });

  it('adds up, a handed-on cheque at its own amount', () => {
    const rows: Row[] = [
      { ...newRow('cash', d), amount: 1_000_000 } as Row,
      { ...newRow('endorse', d), chequeId: 3 } as Row,
    ];
    expect(totalOf(rows, [{ id: 3, amount: 4_000_000 }])).toBe(5_000_000);
    expect(totalOf(rows, [])).toBe(1_000_000);
  });
});

describe('settling a balance', () => {
  it('takes a debtor’s balance on a receipt and a creditor’s on a payment', () => {
    expect(settleAmount('receipt', 2_500_000)).toBe(2_500_000);
    expect(settleAmount('receipt', -2_500_000)).toBe(0);
    expect(settleAmount('payment', -900_000)).toBe(900_000);
    expect(settleAmount('payment', 900_000)).toBe(0);
  });

  it('shows the balance after saving', () => {
    expect(balanceAfter('receipt', 2_500_000, 2_500_000)).toBe(0);
    expect(balanceAfter('payment', -900_000, 400_000)).toBe(-500_000);
  });

  it('fills the last amount so the rows make the target, never below zero', () => {
    const rows: Row[] = [{ ...newRow('bank', d), amount: 300_000 } as Row, newRow('cash', d)];
    const filled = fillTo(rows, 1_000_000, []);
    expect(filled.map((r) => ('amount' in r ? r.amount : null))).toEqual([300_000, 700_000]);
    expect(fillTo(rows, 100_000, []).map((r) => ('amount' in r ? r.amount : null))).toEqual([300_000, null]);
  });
});

describe('the request body', () => {
  it('a payment cheque is drawn on the chosen account and carries its bank', () => {
    const r = { ...newRow('cheque', d), serialNo: '123456', dueDate: '2027-01-10', amount: 2_000_000 } as Row;
    expect(toInput(r, 'payment', banks)).toEqual({
      method: 'cheque',
      bankAccountId: 7,
      cheque: {
        sayadId: null,
        serialNo: '123456',
        bankName: 'ملت',
        dueDate: '2027-01-10',
        amount: 2_000_000,
        drawer: null,
      },
    });
    // A received cheque stays in hand: no account, the bank as typed.
    expect(toInput({ ...r, bankName: 'صادرات' } as Row, 'receipt', banks)).toMatchObject({
      bankAccountId: null,
      cheque: { bankName: 'صادرات' },
    });
  });

  it('is checked by the server’s own contract, with Persian messages on the right fields', () => {
    const body = {
      kind: 'receipt',
      date: '2026-12-17',
      description: '',
      partyId: null,
      accountId: null,
      items: [
        toInput(newRow('cash', d), 'receipt', banks),
        toInput({ ...newRow('cheque', d), sayadId: '1234' } as Row, 'receipt', banks),
      ],
    };
    const errors = fieldErrors(TreasuryDocInput, body)!;
    expect(errors['items.0.amount']).toBe('این فیلد الزامی است');
    expect(errors['items.1.cheque.sayadId']).toBe('شناسه صیادی ۱۶ رقم است');
    expect(errors['items.1.cheque.serialNo']).toBeDefined();
    const ok = {
      ...body,
      partyId: 5,
      items: [toInput({ ...newRow('cash', d), amount: 10 } as Row, 'receipt', banks)],
    };
    expect(fieldErrors(TreasuryDocInput, ok)).toBeNull();
  });

  it('groups a Sayad id in fours while it is typed', () => {
    expect(sayadGroups('1234567890123456')).toBe('1234 5678 9012 3456');
    expect(sayadGroups('12345')).toBe('1234 5');
  });
});
