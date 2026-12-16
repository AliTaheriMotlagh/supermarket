import { generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIso } from '#iran/jalali.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';
import { parseTaxId } from '../invoice.ts';
import { fakeMoadian } from './fake-moadian.ts';

// The whole path against a strict stand-in for the tax administration: sales and returns become
// signed, encrypted invoices; acceptance, rejection, fixes and outages are followed to the end.
const MEMORY = 'A11216';
const taxpayer = generateKeyPairSync('rsa', { modulusLength: 2048 });
const tax = fakeMoadian({ memoryId: MEMORY, taxpayerKey: taxpayer.publicKey });
let s: TestSystem;
let shiftId: number;
let milk: number;
let bread: number;
let n = 0;

const sell = async (productId: number, qty: number) =>
  s.sales.posSale(s.admin, {
    clientUuid: `moadian-test-${++n}`,
    shiftId,
    lines: [{ productId, qty }],
    payments: [{ method: 'cash', amount: (110_000 * qty) / 1000 }],
  });

beforeAll(async () => {
  s = await createTestSystem({
    moadian: {
      privateKey: taxpayer.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
      certificate: Buffer.from('test certificate').toString('base64'),
      fetch: tax.fetch,
    },
  });
  const current = await s.settings.get();
  await s.settings.update(s.admin, {
    ...current,
    store: { ...current.store, economicCode: '14003778990' },
    moadian: { enabled: true, memoryId: MEMORY, startDate: todayIso() },
  });
  const unit = (await s.catalog.listUnits())[0]!.id;
  milk = (
    await s.catalog.create(s.admin, { name: 'شیر', unitId: unit, salePrice: 110_000, taxId: '2710000138624' })
  ).id;
  bread = (await s.catalog.create(s.admin, { name: 'نان', unitId: unit, salePrice: 110_000 })).id;
  const register = (await s.sales.listRegisters())[0]!;
  shiftId = (await s.sales.openShift(s.admin, { registerId: register.id, openingCash: 0 })).id;
});
afterAll(() => s.close());

describe('سامانه مؤدیان', () => {
  it('sends a checkout receipt as a type-2 invoice and records its acceptance', async () => {
    const sale = await sell(milk, 3000);
    expect(await s.moadian.sync()).toEqual({ created: 1, sent: 1, decided: 1 });
    const info = await s.moadian.forSale(sale.id);
    expect(info).toMatchObject({ status: 'success' });
    expect(parseTaxId(info!.taxid)?.valid).toBe(true);
    const inv = tax.invoices().at(-1)!;
    expect(inv.header).toMatchObject({
      inty: 2,
      ins: 1,
      tins: '14003778990',
      tadis: 300_000,
      tvam: 30_000,
      tbill: 330_000,
    });
    expect(inv.body).toEqual([
      expect.objectContaining({ sstid: '2710000138624', am: 3, fee: 100_000, vra: 10, vam: 30_000 }),
    ]);
  });

  it('holds a sale whose product has no tax id, then sends it once fixed', async () => {
    const sale = await sell(bread, 1000);
    await s.moadian.sync();
    const [row] = (await s.moadian.list({ status: 'failed' })).rows;
    expect(row).toMatchObject({
      saleId: sale.id,
      errors: ['شناسه ۱۳ رقمی کالا/خدمت برای «نان» ثبت نشده است'],
    });
    const product = await s.catalog.get(bread);
    await s.catalog.update(s.admin, bread, {
      ...product,
      unitId: product.unitId,
      taxId: '2710000138631',
    } as never);
    await s.moadian.retry(s.admin, row!.id);
    await s.moadian.sync();
    expect((await s.moadian.forSale(sale.id))?.status).toBe('success');
  });

  it('sends a partial return as what remains, and a full return as a cancellation', async () => {
    const sale = await sell(milk, 3000);
    await s.moadian.sync();
    const original = (await s.moadian.forSale(sale.id))!.taxid;
    const lineId = sale.lines[0]!.id;
    const first = await s.sales.posReturn(s.admin, {
      clientUuid: `moadian-ret-${++n}`,
      shiftId,
      originalSaleId: sale.id,
      lines: [{ saleLineId: lineId, qty: 1000 }],
    });
    const second = await s.sales.posReturn(s.admin, {
      clientUuid: `moadian-ret-${++n}`,
      shiftId,
      originalSaleId: sale.id,
      lines: [{ saleLineId: lineId, qty: 2000 }],
    });
    await s.moadian.sync(); // the first return; the second waits for it to be accepted
    expect((await s.moadian.forSale(first.id))?.status).toBe('success');
    expect(await s.moadian.forSale(second.id)).toBeNull();
    const partial = tax.invoices().at(-1)!;
    expect(partial.header).toMatchObject({ ins: 4, irtaxid: original, tadis: 200_000 });
    expect(partial.body[0]).toMatchObject({ am: 2 });
    await s.moadian.sync();
    const cancel = tax.invoices().at(-1)!;
    expect(cancel.header).toMatchObject({ ins: 3, irtaxid: (await s.moadian.forSale(first.id))!.taxid });
    expect(cancel.body).toEqual([]);
    expect((await s.moadian.forSale(second.id))?.status).toBe('success');
  });

  it('sends a wholesale invoice to an identified company as type 1 on credit', async () => {
    const { id: customerId } = await s.parties.create(s.admin, {
      kind: 'company',
      name: 'رستوران شاندیز',
      isCustomer: true,
      economicCode: '10100302746',
    });
    const warehouseId = (await s.inventory.listWarehouses())[0]!.id;
    const invoice = await s.sales.createInvoice(s.admin, {
      customerId,
      warehouseId,
      lines: [{ productId: milk, qty: 10_000 }],
    });
    await s.moadian.sync();
    expect((await s.moadian.forSale(invoice.id))?.status).toBe('success');
    expect(tax.invoices().at(-1)!.header).toMatchObject({ inty: 1, tob: 2, tinb: '10100302746', setm: 2 });
  });

  it('keeps invoices queued through an outage and sends them when the service is back', async () => {
    tax.state.offline = true;
    const sale = await sell(milk, 1000);
    await s.moadian.sync();
    expect((await s.moadian.forSale(sale.id))?.status).toBe('queued');
    expect((await s.moadian.status()).lastError).toMatch(/ارتباط با سامانه مؤدیان برقرار نشد/);
    tax.state.offline = false;
    await s.moadian.sync();
    expect((await s.moadian.forSale(sale.id))?.status).toBe('success');
    expect((await s.moadian.status()).lastError).toBeNull();
  });

  it('gives a new sale its tax id at once, for the printed receipt, and sends it with that id', async () => {
    const sale = await sell(milk, 1000);
    const now = await s.moadian.forSale(sale.id);
    expect(now).toMatchObject({ status: 'queued' });
    expect(parseTaxId(now!.taxid)?.valid).toBe(true);
    await s.moadian.sync();
    expect(await s.moadian.forSale(sale.id)).toMatchObject({ status: 'success', taxid: now!.taxid });
  });

  it('checks the configuration against the service', async () => {
    expect(await s.moadian.check()).toMatchObject({ fiscalStatus: 'ACTIVE' });
  });

  it('every accepted tax id is unique and valid', async () => {
    const { rows } = await s.moadian.list({ status: 'success', pageSize: 500 });
    expect(new Set(rows.map((r) => r.taxid)).size).toBe(rows.length);
    expect(rows.every((r) => parseTaxId(r.taxid)?.valid)).toBe(true);
  });
});
