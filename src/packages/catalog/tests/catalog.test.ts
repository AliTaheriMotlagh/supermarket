import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gtinCheckDigit, isValidGtin } from '#barcode/index.ts';
import { todayIso } from '#iran/jalali.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let unit: Record<string, number>;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

/** A valid EAN-13 from a 12-digit body. */
const ean = (body: string) => body + gtinCheckDigit(body);

beforeAll(async () => {
  s = await createTestSystem();
  unit = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
});
afterAll(() => s.close());

describe('corporate coding', () => {
  it('nests category codes and numbers products inside their category', async () => {
    const dairy = await s.catalog.createCategory(s.admin, { name: 'لبنیات' });
    const milk = await s.catalog.createCategory(s.admin, { name: 'شیر', parentId: dairy.id });
    const drinks = await s.catalog.createCategory(s.admin, { name: 'نوشیدنی' });
    expect([dairy.code, milk.code, drinks.code]).toEqual(['01', '0101', '02']);

    const a = await s.catalog.create(s.admin, {
      name: 'شیر کم‌چرب ۱ لیتری',
      categoryId: milk.id,
      unitId: unit['عدد']!,
      salePrice: 450_000,
    });
    const b = await s.catalog.create(s.admin, {
      name: 'شیر پرچرب',
      categoryId: milk.id,
      unitId: unit['عدد']!,
      salePrice: 480_000,
    });
    const loose = await s.catalog.create(s.admin, {
      name: 'کیسه پلاستیک',
      unitId: unit['عدد']!,
      salePrice: 10_000,
    });
    expect([a.code, b.code, loose.code]).toEqual(['01010001', '01010002', '000001']);
  });

  it('skips codes already taken by hand', async () => {
    const [cat] = (await s.catalog.listCategories()).filter((c) => c.code === '02');
    await s.catalog.create(s.admin, {
      code: '020001',
      name: 'دوغ',
      categoryId: cat!.id,
      unitId: unit['عدد']!,
      salePrice: 1,
    });
    const next = await s.catalog.create(s.admin, {
      name: 'آب معدنی',
      categoryId: cat!.id,
      unitId: unit['عدد']!,
      salePrice: 1,
    });
    expect(next.code).toBe('020002');
  });

  it('refuses a duplicate code with a clear message', async () => {
    expect(
      await failure(
        s.catalog.create(s.admin, { code: '020001', name: 'x', unitId: unit['عدد']!, salePrice: 1 }),
      ),
    ).toBe('کد کالا تکراری است');
  });
});

describe('barcodes', () => {
  it('accepts valid GTINs, rejects bad check digits and barcodes owned by another product', async () => {
    const good = ean('626000000001');
    const { id } = await s.catalog.create(s.admin, {
      name: 'ماکارونی',
      unitId: unit['عدد']!,
      salePrice: 1,
      barcodes: [{ code: good }],
    });
    expect((await s.catalog.get(id)).barcodes).toEqual([{ code: good, unitId: null }]);

    const bad = good.slice(0, 12) + ((Number(good[12]) + 1) % 10);
    expect(
      await failure(
        s.catalog.create(s.admin, {
          name: 'x',
          unitId: unit['عدد']!,
          salePrice: 1,
          barcodes: [{ code: bad }],
        }),
      ),
    ).toMatch(/رقم کنترل/);
    expect(
      await failure(
        s.catalog.create(s.admin, {
          name: 'y',
          unitId: unit['عدد']!,
          salePrice: 1,
          barcodes: [{ code: good }],
        }),
      ),
    ).toMatch(/ماکارونی/);
  });

  it('issues internal EAN-13 codes in the store prefix', async () => {
    const { id } = await s.catalog.create(s.admin, {
      name: 'نان سنگک',
      unitId: unit['عدد']!,
      salePrice: 1,
      generateBarcode: true,
    });
    const [code] = (await s.catalog.get(id)).barcodes;
    expect(code!.code).toMatch(/^200\d{10}$/);
    expect(isValidGtin(code!.code)).toBe(true);
  });

  it('accepts Persian digits from keyboards and scanners', async () => {
    const { id } = await s.catalog.create(s.admin, {
      name: 'کبریت',
      unitId: unit['عدد']!,
      salePrice: 1,
      barcodes: [{ code: 'ABC-۱۲۳' }],
    });
    expect((await s.catalog.lookup('abc-123'))?.product.id).toBe(id);
  });
});

describe('lookup', () => {
  it('resolves pack barcodes, product codes and scale labels', async () => {
    const carton = ean('626000000002');
    const { id, code } = await s.catalog.create(s.admin, {
      name: 'نوشابه قوطی',
      unitId: unit['عدد']!,
      salePrice: 300_000,
      units: [{ unitId: unit['کارتن']!, factor: 24_000 }],
      barcodes: [{ code: ean('626000000003') }, { code: carton, unitId: unit['کارتن']! }],
    });
    const byCarton = await s.catalog.lookup(carton);
    expect([byCarton?.product.id, byCarton?.unitId]).toEqual([id, unit['کارتن']]);
    expect((await s.catalog.lookup(code))?.product.id).toBe(id);

    const cheese = await s.catalog.create(s.admin, {
      name: 'پنیر لیقوان فله',
      unitId: unit['کیلوگرم']!,
      salePrice: 4_000_000,
      isWeighable: true,
      scaleCode: 123,
    });
    const label = ean('210012301250'); // item 00123, 1.250 kg
    expect(await s.catalog.lookup(label)).toMatchObject({ product: { id: cheese.id }, qtyMilli: 1_250 });
    expect(await s.catalog.lookup(ean('210099901250'))).toBeNull();
  });

  it('refuses a scale code already in use', async () => {
    expect(
      await failure(
        s.catalog.create(s.admin, {
          name: 'پنیر دیگر',
          unitId: unit['کیلوگرم']!,
          salePrice: 1,
          isWeighable: true,
          scaleCode: 123,
        }),
      ),
    ).toBe('کد ترازو برای کالای دیگری ثبت شده است');
  });

  it('requires a decimal unit for weighed goods', async () => {
    expect(
      await failure(
        s.catalog.create(s.admin, { name: 'x', unitId: unit['عدد']!, salePrice: 1, isWeighable: true }),
      ),
    ).toMatch(/واحد اعشاری/);
  });
});

describe('search', () => {
  it('matches every word anywhere in the name, ignoring letter variants and half-spaces', async () => {
    const names = (await s.catalog.list({ q: 'شير كمچرب' })).rows.map((p) => p.name);
    expect(names).toEqual(['شیر کم‌چرب ۱ لیتری']);
    expect((await s.catalog.list({ q: '01010002' })).rows.map((p) => p.name)).toEqual(['شیر پرچرب']);
  });
});

describe('prices', () => {
  it('logs every price change', async () => {
    const { id } = await s.catalog.create(s.admin, {
      name: 'روغن مایع',
      unitId: unit['عدد']!,
      salePrice: 1_000_000,
    });
    const p = await s.catalog.get(id);
    await s.catalog.update(s.admin, id, {
      ...p,
      salePrice: 1_200_000,
      wholesalePrice: 1_000_000,
      barcodes: [],
      units: [],
    });
    const history = await s.catalog.priceHistory(id);
    expect(history.map((h) => [h.field, h.oldValue, h.newValue]).sort()).toEqual([
      ['salePrice', 1_000_000, 1_200_000],
      ['wholesalePrice', 0, 1_000_000],
    ]);
  });

  it('reprices a whole category, rounded', async () => {
    const milk = (await s.catalog.listCategories()).find((c) => c.code === '0101')!;
    const { changed } = await s.catalog.bulkPrice(s.admin, {
      categoryId: milk.id,
      field: 'salePrice',
      mode: 'percent',
      value: 1_000,
      roundTo: 10_000,
    });
    expect(changed).toBe(2);
    const prices = (await s.catalog.list({ categoryId: milk.id })).rows.map((p) => p.salePrice);
    expect(prices).toEqual([500_000, 530_000]); // 495,000 and 528,000 rounded to 1,000 Toman
  });
});

describe('price rules', () => {
  it('refuses a sale price above the printed consumer price, for the product and its packs', async () => {
    const base = { name: 'کنسرو لوبیا', unitId: unit['عدد']!, consumerPrice: 450_000 };
    expect(await failure(s.catalog.create(s.admin, { ...base, salePrice: 460_000 }))).toBe(
      'قیمت فروش (۴۶,۰۰۰ تومان) از قیمت مصرف‌کننده (۴۵,۰۰۰ تومان) بیشتر است',
    );
    expect(
      await failure(
        s.catalog.create(s.admin, {
          ...base,
          salePrice: 450_000,
          units: [{ unitId: unit['کارتن']!, factor: 12_000, salePrice: 5_500_000 }],
        }),
      ),
    ).toBe('قیمت فروش واحد فرعی ۱ (۵۵۰,۰۰۰ تومان) از قیمت مصرف‌کننده آن (۵۴۰,۰۰۰ تومان) بیشتر است');
    await expect(s.catalog.create(s.admin, { ...base, salePrice: 450_000 })).resolves.toBeTruthy();
  });

  it('checks the 13 digits of the product tax id', async () => {
    expect(
      await failure(
        s.catalog.create(s.admin, { name: 'کالا ۱', unitId: unit['عدد']!, salePrice: 1, taxId: '123' }),
      ),
    ).toBe('شناسه کالا در سامانه مؤدیان ۱۳ رقم است');
    const ok = await s.catalog.create(s.admin, {
      name: 'کالا ۲',
      unitId: unit['عدد']!,
      salePrice: 1,
      taxId: '۲۷۱۰۰۰۰۱۳۸۶۲۴',
    });
    expect((await s.catalog.get(ok.id)).taxId).toBe('2710000138624');
  });

  it('a bulk change never makes a price zero and stops at the consumer price', async () => {
    const { id: cheap } = await s.catalog.create(s.admin, {
      name: 'آدامس',
      unitId: unit['عدد']!,
      salePrice: 50_000,
      consumerPrice: 52_000,
      brandId: (await s.catalog.createBrand(s.admin, { name: 'برند آزمون' })).id,
    });
    const brandId = (await s.catalog.get(cheap)).brandId!;
    expect(
      await failure(
        s.catalog.bulkPrice(s.admin, { brandId, field: 'salePrice', mode: 'percent', value: -10_000 }),
      ),
    ).toMatch(/درصد کاهش/);
    expect(
      await failure(
        s.catalog.bulkPrice(s.admin, { brandId, field: 'salePrice', mode: 'amount', value: -50_000 }),
      ),
    ).toBe('این تغییر قیمت فروش ۱ کالا را صفر یا منفی می‌کند؛ مثلاً «آدامس»');
    const r = await s.catalog.bulkPrice(s.admin, {
      brandId,
      field: 'salePrice',
      mode: 'percent',
      value: 2_000,
      roundTo: 10,
    });
    expect(r).toEqual({ changed: 1, cappedAtConsumerPrice: 1 });
    expect((await s.catalog.get(cheap)).salePrice).toBe(52_000);
  });
});

describe('shelf labels after a price change', () => {
  it('lists the products whose sale price changed since a day', async () => {
    const { id: changed } = await s.catalog.create(s.admin, {
      name: 'عدس',
      unitId: unit['عدد']!,
      salePrice: 300_000,
    });
    const { id: same } = await s.catalog.create(s.admin, {
      name: 'لپه',
      unitId: unit['عدد']!,
      salePrice: 300_000,
    });
    const p = await s.catalog.get(changed);
    await s.catalog.update(s.admin, changed, { ...p, salePrice: 320_000, barcodes: [], units: [] });
    const ids = (await s.catalog.list({ priceChangedSince: todayIso(), pageSize: 500 })).rows.map(
      (r) => r.id,
    );
    expect(ids).toContain(changed);
    expect(ids).not.toContain(same);
    expect((await s.catalog.list({ priceChangedSince: '2099-01-01' })).total).toBe(0);
  });
});

describe('POS catalog', () => {
  it('sends everything once, then only what changed', async () => {
    const full = await s.catalog.posCatalog(0);
    expect(full.full).toBe(true);
    expect(full.vatRateBp).toBe(1_000);
    const soda = full.items.find((i) => i.name === 'نوشابه قوطی')!;
    expect(soda.units).toEqual([{ unitId: unit['کارتن'], name: 'کارتن', factor: 24_000, price: 7_200_000 }]);

    expect((await s.catalog.posCatalog(full.version)).items).toEqual([]);

    const p = await s.catalog.get(soda.id);
    await s.catalog.update(s.admin, soda.id, { ...p, isActive: false });
    const delta = await s.catalog.posCatalog(full.version);
    expect(delta.full).toBe(false);
    expect(delta.items.map((i) => [i.id, i.active])).toEqual([[soda.id, false]]);
    expect((await s.catalog.posCatalog(0)).items.some((i) => i.id === soda.id)).toBe(false);
  });

  it('marks VAT-exempt goods with a zero rate', async () => {
    const { id } = await s.catalog.create(s.admin, {
      name: 'نان لواش',
      unitId: unit['عدد']!,
      salePrice: 50_000,
      vatExempt: true,
    });
    const item = (await s.catalog.posCatalog(0)).items.find((i) => i.id === id)!;
    expect(item.vatRateBp).toBe(0);
  });
});

describe('import from a file', () => {
  it('creates new products with their group, brand and unit, updates known ones, and skips bad rows', async () => {
    const tea = ean('626010009001');
    const { id: known } = await s.catalog.create(s.admin, {
      name: 'چای کیسه‌ای ۲۵ عددی',
      unitId: unit['عدد']!,
      salePrice: 900_000,
      barcodes: [{ code: tea }],
    });
    const rows = [
      // Arabic letters and a new group, brand and unit.
      {
        row: 2,
        name: 'روغن سرخ كردني ۱.۵ ليتري',
        barcode: ean('626010009002'),
        category: 'روغن',
        brand: 'لادن',
        unit: 'بطری',
        salePrice: 1_850_000,
      },
      // Found by barcode: only the price the file carries changes.
      { row: 3, barcode: tea, salePrice: 950_000 },
      // Selling above the consumer price is refused, like in the form.
      { row: 4, name: 'کالای گران', salePrice: 500_000, consumerPrice: 400_000 },
      { row: 5, salePrice: 100 },
      {
        row: 6,
        name: 'برنج ۱۰ کیلویی',
        category: 'روغن',
        salePrice: 30_000_000,
        qty: 12_000,
        purchasePrice: 25_000_000,
      },
    ];

    const check = await s.catalog.importProducts(s.admin, { rows, dryRun: true });
    expect([check.created, check.updated, check.errors.map((e) => e.row)]).toEqual([2, 1, [4, 5]]);
    expect(check.errors[0]!.message).toMatch(/قیمت مصرف‌کننده/);
    expect(check.errors[1]!.message).toBe('نام کالا خالی است');
    // A check writes nothing.
    expect((await s.catalog.list({ q: 'لادن' })).total).toBe(0);

    const done = await s.catalog.importProducts(s.admin, { rows });
    expect([done.created, done.updated, done.errors.length]).toEqual([2, 1, 2]);
    const oil = (await s.catalog.list({ q: 'روغن لادن' })).rows[0]!;
    expect([oil.name, oil.categoryName, oil.brandName, oil.unitName]).toEqual([
      'روغن سرخ کردنی ۱.۵ لیتری',
      'روغن',
      'لادن',
      'بطری',
    ]);
    expect((await s.catalog.get(known)).salePrice).toBe(950_000);
    expect((await s.catalog.get(known)).name).toBe('چای کیسه‌ای ۲۵ عددی');
    expect(done.stock).toEqual([{ productId: expect.any(Number), qty: 12_000, unitCost: 25_000_000 }]);

    // Importing the same file again updates instead of duplicating.
    const again = await s.catalog.importProducts(s.admin, { rows: rows.slice(0, 2) });
    expect([again.created, again.updated]).toEqual([0, 2]);
  });
});
