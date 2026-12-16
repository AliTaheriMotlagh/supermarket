import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '#platform/actor.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let visitor: Actor;
let visitorId: number;
let otherVisitorId: number;
let myCustomer: number;
let theirCustomer: number;
let rice: number;
let warehouseId: number;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

beforeAll(async () => {
  s = await createTestSystem();
  warehouseId = (await s.inventory.listWarehouses())[0]!.id;
  const unit = (await s.catalog.listUnits()).find((u) => u.name === 'عدد')!.id;
  ({ id: rice } = await s.catalog.create(s.admin, {
    name: 'برنج ۱۰ کیلویی',
    unitId: unit,
    salePrice: 25_000_000,
    wholesalePrice: 20_000_000,
  }));
  await s.inventory.createDoc(s.admin, {
    kind: 'opening',
    warehouseId,
    lines: [{ productId: rice, qty: 50_000, unitCost: 18_000_000 }],
  });
  ({ id: visitorId } = await s.parties.create(s.admin, {
    name: 'علی ویزیتور',
    isVisitor: true,
    commissionBp: 200,
  }));
  ({ id: otherVisitorId } = await s.parties.create(s.admin, { name: 'رضا ویزیتور', isVisitor: true }));
  ({ id: myCustomer } = await s.parties.create(s.admin, {
    name: 'بقالی سر کوچه',
    isCustomer: true,
    visitorId,
  }));
  ({ id: theirCustomer } = await s.parties.create(s.admin, {
    name: 'فروشگاه دیگر',
    isCustomer: true,
    visitorId: otherVisitorId,
  }));
  const { id: userId } = await s.auth.createUser(s.admin, {
    username: 'visitor1',
    fullName: 'علی ویزیتور',
    roleId: await s.auth.roleIdByCode('visitor'),
    partyId: visitorId,
    password: '123456',
  });
  visitor = (await s.auth.actorOf(userId))!;
});
afterAll(() => s.close());

describe('customers', () => {
  it('lists the visitor\'s own customers; a search also finds customers no visitor has yet', async () => {
    await s.parties.create(s.admin, { name: 'بقالی تازه‌وارد', isCustomer: true });
    const names = async (q?: string) => (await s.visitors.myCustomers(visitor, q)).rows.map((c) => c.name);
    expect(await names()).toEqual(['بقالی سر کوچه']);
    // Own customers first; another visitor's customers never.
    expect(await names('بقالی')).toEqual(['بقالی سر کوچه', 'بقالی تازه‌وارد']);
    expect(await names('فروشگاه دیگر')).toEqual([]);
    // Arabic letters and Persian digits find the same customers.
    expect(await names('بقالي تازه')).toEqual(['بقالی تازه‌وارد']);
  });
});

describe('orders', () => {
  it('are taken by the visitor for their own customers at wholesale prices', async () => {
    const order = await s.visitors.createOrder(visitor, {
      customerId: myCustomer,
      lines: [{ productId: rice, qty: 3_000 }],
    });
    expect([order.status, order.total, order.visitorId]).toEqual(['submitted', 60_000_000, visitorId]);
    expect(
      await failure(
        s.visitors.createOrder(visitor, {
          customerId: theirCustomer,
          lines: [{ productId: rice, qty: 1_000 }],
        }),
      ),
    ).toMatch(/ویزیتور دیگری/);
    expect(
      await failure(
        s.visitors.createOrder(visitor, {
          customerId: myCustomer,
          lines: [{ productId: rice, qty: 1_000, discount: 5 }],
        }),
      ),
    ).toMatch(/مدیر فروش/);
  });

  it('are visible to their visitor only', async () => {
    const other = await s.visitors.createOrder(s.admin, {
      customerId: theirCustomer,
      visitorId: otherVisitorId,
      lines: [{ productId: rice, qty: 1_000 }],
    });
    expect((await s.visitors.listOrders(visitor)).rows.map((o) => o.visitorId)).toEqual([visitorId]);
    expect((await s.visitors.listOrders(s.admin)).total).toBe(2);
    expect(await failure(s.visitors.getOrder(visitor, other.id))).toMatch(/دسترسی/);
  });

  it('become invoices on approval, keeping the agreed price', async () => {
    const [mine] = (await s.visitors.listOrders(visitor)).rows;
    await s.catalog.update(s.admin, rice, { ...(await s.catalog.get(rice)), wholesalePrice: 21_000_000 });
    expect(await failure(s.visitors.decide(visitor, mine!.id, { approve: true, warehouseId }))).toMatch(
      /مجوز/,
    );
    const order = await s.visitors.decide(s.admin, mine!.id, { approve: true, warehouseId });
    expect(order.status).toBe('invoiced');
    const sale = await s.sales.getSale(order.saleId!);
    expect([sale.channel, sale.total, sale.visitorName]).toEqual(['invoice', 66_000_000, 'علی ویزیتور']);
    expect(await failure(s.visitors.cancel(visitor, mine!.id))).toMatch(/لغو نمی‌شود/);
  });

  it('can be rejected', async () => {
    const order = await s.visitors.createOrder(visitor, {
      customerId: myCustomer,
      lines: [{ productId: rice, qty: 1_000 }],
    });
    const decided = await s.visitors.decide(s.admin, order.id, { approve: false, note: 'موجودی کافی نیست' });
    expect([decided.status, decided.decisionNote]).toEqual(['rejected', 'موجودی کافی نیست']);
  });
});

describe('commission', () => {
  it('is a share of net invoiced sales, posted once per period', async () => {
    const period = { from: '2026-12-01', to: '2026-12-31' };
    const [row] = await s.visitors.commissionReport({ ...period, visitorId });
    expect(row).toMatchObject({
      invoiceCount: 1,
      netSales: 60_000_000,
      rateBp: 200,
      commission: 1_200_000,
      posted: 0,
    });
    const posted = await s.visitors.postCommission(s.admin, { visitorId, ...period });
    expect(posted.amount).toBe(1_200_000);
    expect((await s.parties.get(visitorId)).balance).toBe(-1_200_000);
    expect(
      await failure(s.visitors.postCommission(s.admin, { visitorId, from: '2026-12-15', to: '2026-12-20' })),
    ).toMatch(/قبلاً ثبت/);
  });
});
