/**
 * Products and everything that identifies or prices them: units, brands, categories with corporate
 * coding (کدینگ), barcodes (manufacturer, internal EAN-13, scale labels), price history and bulk
 * repricing. POS terminals keep the whole active catalog in memory and pull deltas by `version`.
 */

import { and, asc, count, desc, eq, inArray, max, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { internalEan13, isValidGtin, normalizeBarcode, parseScaleBarcode } from '#barcode/index.ts';
import {
  type Brand,
  BrandInput,
  BulkPriceInput,
  type Category,
  CategoryInput,
  type PosCatalog,
  type PosItem,
  type PriceChange,
  type Product,
  ProductImportInput,
  type ProductImportResult,
  ProductImportRow,
  ProductInput,
  ProductQuery,
  type ProductRow,
  type Unit,
  UnitInput,
} from '#contracts/catalog.ts';
import type { Page } from '#contracts/common.ts';
import { type Db, isoTs, nextNumber, rows, searchWords } from '#db/client.ts';
import {
  barcodes,
  brands,
  categories,
  priceChanges,
  products,
  productUnits,
  units,
  users,
} from '#db/schema.ts';
import { percentOf, roundTo } from '#iran/money.ts';
import { normalizeFa, searchKey, toEnDigits, toFaDigits } from '#iran/text.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound, toErrorResponse } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import { nextCategoryCode, nextProductCode } from './lib/codes.ts';
import { loadPosItems } from './lib/pos.ts';

/**
 * Product writes take this lock first, so versions are handed out in commit order: once a terminal has
 * seen version N, no transaction can still commit a change numbered N or lower.
 */
/** Products of a category or any of its subcategories. */
const inCategory = (code: string) =>
  inArray(products.categoryId, sql`(select id from categories where code like ${`${code}%`})`);

const lockCatalog = (tx: Db) => tx.execute(sql`select pg_advisory_xact_lock(7001)`);

/** What sales, purchases and stock documents need to know about a product. */
export type DocProduct = {
  id: number;
  code: string;
  name: string;
  unitId: number;
  unitName: string;
  vatExempt: boolean;
  salePrice: number;
  wholesalePrice: number;
  consumerPrice: number;
  lastCost: number;
  isActive: boolean;
  /** Base-unit thousandths per one of each unit (base unit → 1000). */
  factors: Map<number, number>;
  /** Explicit sale price per alternative unit, when set. */
  unitPrices: Map<number, number | null>;
  /** Units counted in whole numbers (عدد، بسته، کارتن), as opposed to kilograms or litres. */
  wholeUnits: Set<number>;
};

/**
 * Base-unit thousandths per one `unitId` of the product, after checking that the product has that
 * unit and that a whole-number unit is not sold in fractions. Every document line goes through it.
 */
export function unitFactor(p: DocProduct, unitId: number, qty: number): number {
  const factor = p.factors.get(unitId);
  ensure(factor, `واحد انتخاب‌شده برای «${p.name}» تعریف نشده است`);
  ensure(!p.wholeUnits.has(unitId) || qty % 1000 === 0, `مقدار «${p.name}» باید عدد صحیح باشد`);
  return factor;
}

export type Lookup = { product: Product; unitId: number; qtyMilli?: number; priceRial?: number };

export function createCatalog({ db, settings }: { db: Db; settings: SettingsModule }) {
  let fullCatalog: { version: number; vatRateBp: number; items: PosItem[] } | null = null;

  async function product(id: number, exec: Db = db): Promise<Product> {
    const [p] = await exec
      .select({
        id: products.id,
        code: products.code,
        name: products.name,
        categoryId: products.categoryId,
        categoryName: categories.name,
        brandId: products.brandId,
        brandName: brands.name,
        unitId: products.unitId,
        unitName: units.name,
        vatExempt: products.vatExempt,
        salePrice: products.salePrice,
        wholesalePrice: products.wholesalePrice,
        consumerPrice: products.consumerPrice,
        lastCost: products.lastCost,
        minStock: products.minStock,
        isWeighable: products.isWeighable,
        scaleCode: products.scaleCode,
        taxId: products.taxId,
        isActive: products.isActive,
      })
      .from(products)
      .innerJoin(units, eq(units.id, products.unitId))
      .leftJoin(categories, eq(categories.id, products.categoryId))
      .leftJoin(brands, eq(brands.id, products.brandId))
      .where(eq(products.id, id));
    if (!p) throw notFound('کالا');
    const [alt, codes, stock] = await Promise.all([
      exec
        .select({
          unitId: productUnits.unitId,
          unitName: units.name,
          factor: productUnits.factor,
          salePrice: productUnits.salePrice,
        })
        .from(productUnits)
        .innerJoin(units, eq(units.id, productUnits.unitId))
        .where(eq(productUnits.productId, id))
        .orderBy(asc(productUnits.factor)),
      exec
        .select({ code: barcodes.code, unitId: barcodes.unitId })
        .from(barcodes)
        .where(eq(barcodes.productId, id)),
      rows<{ qty: number | null }>(
        exec,
        sql`select sum(qty) as qty from stock_levels where product_id = ${id}`,
      ),
    ]);
    return { ...p, units: alt, barcodes: codes, stock: stock[0]?.qty ?? 0 };
  }

  /** Checks units and barcodes of an input against each other and the store's rules. */
  async function validate(tx: Db, p: ProductInput, selfId?: number) {
    const [base] = await tx.select().from(units).where(eq(units.id, p.unitId));
    ensure(base, 'واحد کالا پیدا نشد');
    ensure(!p.isWeighable || base.isDecimal, 'کالای وزنی باید واحد اعشاری (مثل کیلوگرم) داشته باشد');
    const unitIds = p.units.map((u) => u.unitId);
    ensure(!unitIds.includes(p.unitId), 'واحد اصلی را در واحدهای فرعی تکرار نکنید');
    ensure(new Set(unitIds).size === unitIds.length, 'هر واحد فرعی فقط یک بار تعریف می‌شود');
    const allowedUnits = new Set([p.unitId, ...unitIds]);
    const codes = p.barcodes.map((b) => ({ code: normalizeBarcode(b.code), unitId: b.unitId ?? null }));
    for (const b of codes) {
      ensure(
        !/^\d{8}$|^\d{12,14}$/.test(b.code) || isValidGtin(b.code),
        `رقم کنترل بارکد ${b.code} نادرست است`,
      );
      ensure(b.unitId == null || allowedUnits.has(b.unitId), `واحد بارکد ${b.code} جزو واحدهای کالا نیست`);
    }
    ensure(new Set(codes.map((b) => b.code)).size === codes.length, 'بارکد تکراری در فهرست بارکدها');
    if (p.scaleCode != null) {
      const s = await settings.get(tx);
      ensure(
        p.scaleCode < 10 ** s.scale.itemDigits,
        `کد ترازو حداکثر ${toFaDigits(String(s.scale.itemDigits))} رقم است`,
      );
    }
    if (codes.length) {
      const [taken] = await tx
        .select({ code: barcodes.code, name: products.name })
        .from(barcodes)
        .innerJoin(products, eq(products.id, barcodes.productId))
        .where(
          and(
            inArray(
              barcodes.code,
              codes.map((b) => b.code),
            ),
            selfId ? sql`${barcodes.productId} <> ${selfId}` : undefined,
          ),
        )
        .limit(1);
      ensure(!taken, `بارکد ${taken?.code} قبلاً برای «${taken?.name}» ثبت شده است`);
    }
    return codes;
  }

  async function fields(tx: Db, p: ProductInput) {
    const name = normalizeFa(p.name);
    const brand = p.brandId
      ? (await tx.select({ name: brands.name }).from(brands).where(eq(brands.id, p.brandId)))[0]
      : undefined;
    return {
      name,
      categoryId: p.categoryId ?? null,
      brandId: p.brandId ?? null,
      unitId: p.unitId,
      vatExempt: p.vatExempt,
      salePrice: p.salePrice,
      wholesalePrice: p.wholesalePrice,
      consumerPrice: p.consumerPrice,
      minStock: p.minStock,
      isWeighable: p.isWeighable,
      scaleCode: p.scaleCode ?? null,
      taxId: p.taxId ?? null,
      isActive: p.isActive,
      searchKey: searchKey(`${name} ${brand?.name ?? ''}`),
    };
  }

  async function saveChildren(
    tx: Db,
    id: number,
    p: ProductInput,
    codes: { code: string; unitId: number | null }[],
  ) {
    await tx.delete(productUnits).where(eq(productUnits.productId, id));
    if (p.units.length)
      await tx.insert(productUnits).values(
        p.units.map((u) => ({
          productId: id,
          unitId: u.unitId,
          factor: u.factor,
          salePrice: u.salePrice ?? null,
        })),
      );
    await tx.delete(barcodes).where(eq(barcodes.productId, id));
    if (p.generateBarcode && codes.length === 0) {
      const s = await settings.get(tx);
      codes.push({
        code: internalEan13(s.barcode.internalPrefix, await nextNumber(tx, 'barcode:internal')),
        unitId: null,
      });
    }
    if (codes.length) await tx.insert(barcodes).values(codes.map((b) => ({ ...b, productId: id })));
  }

  async function categoryOf(tx: Db, id: number | null | undefined) {
    if (!id) return null;
    const [c] = await tx
      .select({ id: categories.id, code: categories.code })
      .from(categories)
      .where(eq(categories.id, id));
    if (!c) throw notFound('گروه کالا');
    return c;
  }

  async function createIn(tx: Db, actor: Actor, p: ProductInput): Promise<{ id: number; code: string }> {
    const codes = await validate(tx, p);
    const code = p.code ? toEnDigits(p.code) : await nextProductCode(tx, await categoryOf(tx, p.categoryId));
    const [row] = await tx
      .insert(products)
      .values({ ...(await fields(tx, p)), code })
      .returning({ id: products.id });
    await saveChildren(tx, row!.id, p, codes);
    await audit(tx, actor, 'create', 'product', row!.id, { code, name: p.name });
    return { id: row!.id, code };
  }

  async function updateIn(tx: Db, actor: Actor, id: number, p: ProductInput): Promise<void> {
    const [before] = await tx.select().from(products).where(eq(products.id, id)).for('update');
    if (!before) throw notFound('کالا');
    const codes = await validate(tx, p, id);
    await tx
      .update(products)
      .set({
        ...(await fields(tx, p)),
        ...(p.code ? { code: toEnDigits(p.code) } : {}),
        // Units and barcodes live in other tables: always announce the change to POS terminals.
        version: sql`nextval('catalog_version_seq')`,
      })
      .where(eq(products.id, id));
    await saveChildren(tx, id, p, codes);
    const changes = (['salePrice', 'wholesalePrice', 'consumerPrice'] as const)
      .filter((f) => before[f] !== p[f])
      .map((f) => ({ productId: id, field: f, oldValue: before[f], newValue: p[f], userId: actor.userId }));
    if (changes.length) await tx.insert(priceChanges).values(changes);
    await audit(tx, actor, 'update', 'product', id, { name: p.name, salePrice: p.salePrice });
  }

  // ── Import from a file ─────────────────────────────────────────────────────────────

  type ImportNames = {
    units: Map<string, number>;
    brands: Map<string, number>;
    categories: Map<string, number>;
    defaultUnit: number;
  };
  /** Names match whatever their letters (ي/ی, ك/ک), digits, spacing and case. */
  const nameKey = (name: string) => searchKey(name).replace(/\s+/g, ' ').trim();
  /** Units measured in fractions get decimal quantities when the import creates them. */
  const DECIMAL_UNITS = new Set(['کیلوگرم', 'کیلو', 'لیتر', 'متر', 'kg', 'l'].map(nameKey));

  async function importNames(tx: Db): Promise<ImportNames> {
    const [u, b, c] = await Promise.all([
      tx.select({ id: units.id, name: units.name }).from(units).orderBy(asc(units.id)),
      tx.select({ id: brands.id, name: brands.name }).from(brands),
      tx.select({ id: categories.id, name: categories.name }).from(categories).orderBy(asc(categories.code)),
    ]);
    const map = (list: { id: number; name: string }[]) => {
      const m = new Map<string, number>();
      for (const x of list) if (!m.has(nameKey(x.name))) m.set(nameKey(x.name), x.id);
      return m;
    };
    const units_ = map(u);
    return {
      units: units_,
      brands: map(b),
      categories: map(c),
      defaultUnit: units_.get(nameKey('عدد')) ?? u[0]?.id ?? 0,
    };
  }

  /** The id of a named unit, brand or group; created when the store has none by that name. */
  async function named(
    tx: Db,
    actor: Actor,
    kind: 'unit' | 'brand' | 'category',
    name: string,
    names: ImportNames,
  ) {
    const key = nameKey(name);
    const map = kind === 'unit' ? names.units : kind === 'brand' ? names.brands : names.categories;
    const known = map.get(key);
    if (known) return known;
    const clean = normalizeFa(name);
    const id =
      kind === 'unit'
        ? (
            await tx
              .insert(units)
              .values({ name: clean, isDecimal: DECIMAL_UNITS.has(key) })
              .returning({ id: units.id })
          )[0]!.id
        : kind === 'brand'
          ? (await tx.insert(brands).values({ name: clean }).returning({ id: brands.id }))[0]!.id
          : (
              await tx
                .insert(categories)
                .values({ name: clean, code: await nextCategoryCode(tx, null) })
                .returning({ id: categories.id })
            )[0]!.id;
    await audit(tx, actor, 'create', kind, id, { name: clean });
    map.set(key, id);
    return id;
  }

  async function findForImport(tx: Db, r: ProductImportRow): Promise<number | null> {
    if (r.barcode) {
      const [b] = await tx
        .select({ id: barcodes.productId })
        .from(barcodes)
        .where(eq(barcodes.code, normalizeBarcode(r.barcode)));
      if (b) return b.id;
    }
    if (r.code) {
      const [p] = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.code, toEnDigits(r.code)));
      if (p) return p.id;
    }
    return null;
  }

  async function importCreate(
    tx: Db,
    actor: Actor,
    r: ProductImportRow,
    names: ImportNames,
  ): Promise<number> {
    ensure(r.name, 'نام کالا خالی است');
    const p = ProductInput.parse({
      code: r.code,
      name: r.name,
      categoryId: r.category ? await named(tx, actor, 'category', r.category, names) : null,
      brandId: r.brand ? await named(tx, actor, 'brand', r.brand, names) : null,
      unitId: r.unit ? await named(tx, actor, 'unit', r.unit, names) : names.defaultUnit,
      salePrice: r.salePrice ?? 0,
      wholesalePrice: r.wholesalePrice ?? 0,
      consumerPrice: r.consumerPrice ?? 0,
      taxId: r.taxId,
      vatExempt: r.vatExempt ?? false,
      barcodes: r.barcode ? [{ code: r.barcode }] : [],
    });
    return (await createIn(tx, actor, p)).id;
  }

  /** Only what the file carries changes; a unit never changes here (stock is counted in it). */
  async function importUpdate(tx: Db, actor: Actor, id: number, r: ProductImportRow, names: ImportNames) {
    const cur = await product(id, tx);
    const has = cur.barcodes.some((b) => b.code === normalizeBarcode(r.barcode ?? ''));
    const p = ProductInput.parse({
      code: cur.code,
      name: r.name || cur.name,
      categoryId: r.category ? await named(tx, actor, 'category', r.category, names) : cur.categoryId,
      brandId: r.brand ? await named(tx, actor, 'brand', r.brand, names) : cur.brandId,
      unitId: cur.unitId,
      vatExempt: r.vatExempt ?? cur.vatExempt,
      salePrice: r.salePrice ?? cur.salePrice,
      wholesalePrice: r.wholesalePrice ?? cur.wholesalePrice,
      consumerPrice: r.consumerPrice ?? cur.consumerPrice,
      minStock: cur.minStock,
      isWeighable: cur.isWeighable,
      scaleCode: cur.scaleCode,
      taxId: r.taxId || cur.taxId,
      isActive: cur.isActive,
      units: cur.units.map((u) => ({ unitId: u.unitId, factor: u.factor, salePrice: u.salePrice })),
      barcodes: [
        ...cur.barcodes.map((b) => ({ code: b.code, unitId: b.unitId })),
        ...(r.barcode && !has ? [{ code: r.barcode, unitId: null }] : []),
      ],
    });
    await updateIn(tx, actor, id, p);
    return id;
  }

  const module = {
    // ── Units, brands, categories ──────────────────────────────────────────────────────

    listUnits: (): Promise<Unit[]> => db.select().from(units).orderBy(asc(units.id)),

    async createUnit(actor: Actor, input: z.input<typeof UnitInput>): Promise<{ id: number }> {
      const u = UnitInput.parse(input);
      const [row] = await db
        .insert(units)
        .values({ ...u, name: normalizeFa(u.name) })
        .returning({ id: units.id });
      await audit(db, actor, 'create', 'unit', row!.id, u);
      return row!;
    },

    async updateUnit(actor: Actor, id: number, input: z.input<typeof UnitInput>): Promise<void> {
      const u = UnitInput.parse(input);
      await db
        .update(units)
        .set({ ...u, name: normalizeFa(u.name) })
        .where(eq(units.id, id));
      await audit(db, actor, 'update', 'unit', id, u);
    },

    listBrands: (): Promise<Brand[]> => db.select().from(brands).orderBy(asc(brands.name)),

    async createBrand(actor: Actor, input: z.input<typeof BrandInput>): Promise<{ id: number }> {
      const b = BrandInput.parse(input);
      const [row] = await db
        .insert(brands)
        .values({ name: normalizeFa(b.name) })
        .returning({ id: brands.id });
      await audit(db, actor, 'create', 'brand', row!.id, b);
      return row!;
    },

    async updateBrand(actor: Actor, id: number, input: z.input<typeof BrandInput>): Promise<void> {
      const b = BrandInput.parse(input);
      await db
        .update(brands)
        .set({ name: normalizeFa(b.name) })
        .where(eq(brands.id, id));
      await audit(db, actor, 'update', 'brand', id, b);
    },

    listCategories: (): Promise<Category[]> => db.select().from(categories).orderBy(asc(categories.code)),

    async createCategory(
      actor: Actor,
      input: z.input<typeof CategoryInput>,
    ): Promise<{ id: number; code: string }> {
      const c = CategoryInput.parse(input);
      return db.transaction(async (tx) => {
        const code = await nextCategoryCode(tx, await categoryOf(tx, c.parentId));
        const [row] = await tx
          .insert(categories)
          .values({ name: normalizeFa(c.name), parentId: c.parentId ?? null, code, isActive: c.isActive })
          .returning({ id: categories.id });
        await audit(tx, actor, 'create', 'category', row!.id, { ...c, code });
        return { id: row!.id, code };
      });
    },

    /** Renames or (de)activates a category. Its code, and so its products' codes, never change. */
    async updateCategory(actor: Actor, id: number, input: z.input<typeof CategoryInput>): Promise<void> {
      const c = CategoryInput.parse(input);
      const [current] = await db.select().from(categories).where(eq(categories.id, id));
      if (!current) throw notFound('گروه کالا');
      ensure(
        (c.parentId ?? null) === current.parentId,
        'جابه‌جایی گروه در درخت کدینگ مجاز نیست؛ گروه جدید بسازید',
      );
      await db
        .update(categories)
        .set({ name: normalizeFa(c.name), isActive: c.isActive })
        .where(eq(categories.id, id));
      await audit(db, actor, 'update', 'category', id, c);
    },

    // ── Products ──────────────────────────────────────────────────────────────────────

    async list(query: z.input<typeof ProductQuery> = {}): Promise<Page<ProductRow>> {
      const q = ProductQuery.parse(query);
      const category = q.categoryId ? await categoryOf(db, q.categoryId) : null;
      const text = q.q ? toEnDigits(q.q).trim() : '';
      const where = and(
        category ? inCategory(category.code) : undefined,
        q.brandId ? eq(products.brandId, q.brandId) : undefined,
        q.status === 'all' ? undefined : eq(products.isActive, q.status === 'active'),
        q.priceChangedSince
          ? sql`${products.id} = any(array(
              select product_id from price_changes
              where field = 'salePrice' and at >= (${q.priceChangedSince}::date)::timestamp at time zone 'Asia/Tehran'))`
          : undefined,
        // Each branch is indexed (code, primary key, trigram), so the planner combines them in one
        // bitmap scan; an EXISTS here would force a scan of every product.
        text
          ? or(
              eq(products.code, text),
              sql`${products.id} = any(array(select product_id from barcodes where code = ${normalizeBarcode(text)}))`,
              searchWords(products.searchKey, text),
            )
          : undefined,
      );
      const [total] = await db.select({ n: count() }).from(products).where(where);
      const list = await db
        .select({
          id: products.id,
          code: products.code,
          name: products.name,
          categoryId: products.categoryId,
          categoryName: categories.name,
          brandId: products.brandId,
          brandName: brands.name,
          unitId: products.unitId,
          unitName: units.name,
          vatExempt: products.vatExempt,
          salePrice: products.salePrice,
          wholesalePrice: products.wholesalePrice,
          consumerPrice: products.consumerPrice,
          lastCost: products.lastCost,
          minStock: products.minStock,
          isWeighable: products.isWeighable,
          scaleCode: products.scaleCode,
          taxId: products.taxId,
          isActive: products.isActive,
        })
        .from(products)
        .innerJoin(units, eq(units.id, products.unitId))
        .leftJoin(categories, eq(categories.id, products.categoryId))
        .leftJoin(brands, eq(brands.id, products.brandId))
        .where(where)
        .orderBy(asc(products.code))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      const ids = list.map((p) => p.id);
      const [stock, firstBarcode] = ids.length
        ? await Promise.all([
            rows<{ product_id: number; qty: number }>(
              db,
              sql`select product_id, sum(qty) as qty from stock_levels where product_id in ${ids} group by product_id`,
            ),
            rows<{ product_id: number; code: string }>(
              db,
              sql`select distinct on (product_id) product_id, code from barcodes where product_id in ${ids} order by product_id, code`,
            ),
          ])
        : [[], []];
      const stockOf = new Map(stock.map((r) => [r.product_id, r.qty]));
      const barcodeOf = new Map(firstBarcode.map((r) => [r.product_id, r.code]));
      return {
        rows: list.map((p) => ({
          ...p,
          stock: stockOf.get(p.id) ?? 0,
          barcode: barcodeOf.get(p.id) ?? null,
        })),
        total: total?.n ?? 0,
        page: q.page,
        pageSize: q.pageSize,
      };
    },

    get: (id: number): Promise<Product> => product(id),

    async create(actor: Actor, input: z.input<typeof ProductInput>): Promise<{ id: number; code: string }> {
      const p = ProductInput.parse(input);
      return db.transaction(async (tx) => {
        await lockCatalog(tx);
        return createIn(tx, actor, p);
      });
    },

    async update(actor: Actor, id: number, input: z.input<typeof ProductInput>): Promise<void> {
      const p = ProductInput.parse(input);
      await db.transaction(async (tx) => {
        await lockCatalog(tx);
        await updateIn(tx, actor, id, p);
      });
    },

    /**
     * Products from a file (another program's export, a supplier's price list): creates the new ones
     * and updates the ones found by barcode or code, row by row, each under the same rules as the
     * product form. A bad row is reported and skipped; the others go in. `dryRun` writes nothing.
     */
    async importProducts(
      actor: Actor,
      input: z.input<typeof ProductImportInput>,
    ): Promise<ProductImportResult> {
      const { rows: raw, dryRun } = ProductImportInput.parse(input);
      const result: ProductImportResult = { created: 0, updated: 0, errors: [], stock: [] };
      const run = async (tx: Db) => {
        await lockCatalog(tx);
        const names = await importNames(tx);
        for (const [i, item] of raw.entries()) {
          const parsed = ProductImportRow.safeParse(item);
          const rowNo = parsed.success ? parsed.data.row : i + 1;
          if (!parsed.success) {
            result.errors.push({
              row: rowNo,
              message: parsed.error.issues[0]?.message ?? 'ردیف نامعتبر است',
            });
            continue;
          }
          const r = parsed.data;
          try {
            // A savepoint per row: a failed row leaves nothing behind and the rest go on.
            await tx.transaction(async (sp) => {
              const found = await findForImport(sp, r);
              const id = found
                ? await importUpdate(sp, actor, found, r, names)
                : await importCreate(sp, actor, r, names);
              if (found) result.updated++;
              else result.created++;
              if (r.qty)
                result.stock.push({
                  productId: id,
                  qty: r.qty,
                  unitCost: r.purchasePrice ?? r.wholesalePrice ?? 0,
                });
            });
          } catch (e) {
            result.errors.push({ row: rowNo, message: toErrorResponse(e).body.error.message });
          }
        }
      };
      if (!dryRun) {
        await db.transaction(run);
        return result;
      }
      const ROLLBACK = new Error('dry run');
      await db
        .transaction(async (tx) => {
          await run(tx);
          throw ROLLBACK;
        })
        .catch((e) => {
          if (e !== ROLLBACK) throw e;
        });
      return result;
    },

    async priceHistory(id: number): Promise<PriceChange[]> {
      return db
        .select({
          at: isoTs(priceChanges.at),
          field: priceChanges.field,
          oldValue: priceChanges.oldValue,
          newValue: priceChanges.newValue,
          userName: users.fullName,
        })
        .from(priceChanges)
        .leftJoin(users, eq(users.id, priceChanges.userId))
        .where(eq(priceChanges.productId, id))
        .orderBy(desc(priceChanges.at), desc(priceChanges.id))
        .limit(200);
    },

    /** Raises or lowers prices of a selection by a percentage or an amount, rounded, logged. */
    /**
     * Raises or lowers the prices of many products. A sale price never goes above the product's consumer
     * price (it stops there, and the result counts those), and the change is refused if it would leave
     * any price at zero or below.
     */
    async bulkPrice(
      actor: Actor,
      input: z.input<typeof BulkPriceInput>,
    ): Promise<{ changed: number; cappedAtConsumerPrice: number }> {
      const b = BulkPriceInput.parse(input);
      const category = b.categoryId ? await categoryOf(db, b.categoryId) : null;
      const column = b.field === 'salePrice' ? products.salePrice : products.wholesalePrice;
      const changed = await db.transaction(async (tx) => {
        await lockCatalog(tx);
        const selected = await tx
          .select({ id: products.id, name: products.name, price: column, consumer: products.consumerPrice })
          .from(products)
          .where(
            and(
              b.productIds?.length ? inArray(products.id, b.productIds) : undefined,
              category ? inCategory(category.code) : undefined,
              b.brandId ? eq(products.brandId, b.brandId) : undefined,
            ),
          );
        let capped = 0;
        const computed = selected.map((p) => {
          const raw = b.mode === 'percent' ? p.price + percentOf(p.price, b.value) : p.price + b.value;
          let price = roundTo(raw, b.roundTo || 1, 'nearest');
          if (b.field === 'salePrice' && p.consumer > 0 && price > p.consumer) {
            price = p.consumer;
            if (p.price !== p.consumer) capped++;
          }
          return { id: p.id, name: p.name, old: p.price, price };
        });
        const zero = computed.filter((p) => p.price <= 0 && p.old > 0);
        ensure(
          !zero.length,
          `این تغییر ${b.field === 'salePrice' ? 'قیمت فروش' : 'قیمت عمده'} ${toFaDigits(String(zero.length))} کالا را صفر یا منفی می‌کند؛ مثلاً «${zero[0]?.name}»`,
        );
        const updates = computed.filter((p) => p.price !== p.old);
        for (let i = 0; i < updates.length; i += 2_000) {
          const chunk = updates.slice(i, i + 2_000);
          const values = sql.join(
            chunk.map((u) => sql`(${u.id}::bigint, ${u.price}::bigint)`),
            sql`, `,
          );
          await tx.execute(
            sql`update products p set ${sql.identifier(b.field === 'salePrice' ? 'sale_price' : 'wholesale_price')} = v.price
                from (values ${values}) as v(id, price) where p.id = v.id`,
          );
          await tx.insert(priceChanges).values(
            chunk.map((u) => ({
              productId: u.id,
              field: b.field,
              oldValue: u.old,
              newValue: u.price,
              userId: actor.userId,
            })),
          );
        }
        await audit(tx, actor, 'bulk_price', 'product', null, { ...b, changed: updates.length, capped });
        return { changed: updates.length, cappedAtConsumerPrice: capped };
      });
      return changed;
    },

    /**
     * Finds what a scanned or typed code refers to: a barcode (possibly of a pack unit), a product
     * code, or a scale label carrying weight or price.
     */
    async lookup(raw: string): Promise<Lookup | null> {
      const code = normalizeBarcode(raw);
      if (!code) return null;
      const [hit] = await db
        .select({ productId: barcodes.productId, unitId: barcodes.unitId })
        .from(barcodes)
        .where(eq(barcodes.code, code));
      if (hit) {
        const p = await module.get(hit.productId);
        return { product: p, unitId: hit.unitId ?? p.unitId };
      }
      const [byCode] = await db.select({ id: products.id }).from(products).where(eq(products.code, code));
      if (byCode) {
        const p = await module.get(byCode.id);
        return { product: p, unitId: p.unitId };
      }
      const reading = parseScaleBarcode(code, (await settings.get()).scale);
      if (!reading) return null;
      const [scaled] = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.scaleCode, reading.itemCode));
      if (!scaled) return null;
      const p = await module.get(scaled.id);
      return 'weightMilli' in reading
        ? { product: p, unitId: p.unitId, qtyMilli: reading.weightMilli }
        : { product: p, unitId: p.unitId, priceRial: reading.priceRial };
    },

    /**
     * Catalog for POS terminals. `since` = the version they hold (0 = none). Returns only what changed
     * since then (inactive items included, so terminals drop them) or, for since = 0, every active item.
     */
    async posCatalog(since = 0): Promise<PosCatalog> {
      const vatRateBp = (await settings.get()).tax.vatRateBp;
      const [top] = await db.select({ v: max(products.version) }).from(products);
      const version = Number(top?.v ?? 0);
      if (since > 0 && since <= version) {
        const items = since === version ? [] : await loadPosItems(db, sql`p.version > ${since}`, vatRateBp);
        return { version, full: false, vatRateBp, items };
      }
      if (fullCatalog?.version !== version || fullCatalog.vatRateBp !== vatRateBp)
        fullCatalog = { version, vatRateBp, items: await loadPosItems(db, sql`p.is_active`, vatRateBp) };
      return { ...fullCatalog, full: true };
    },

    /** Current catalog version (cheap): lets HTTP answer 304 Not Modified. */
    async version(): Promise<number> {
      const [top] = await db.select({ v: max(products.version) }).from(products);
      return Number(top?.v ?? 0);
    },

    /** Products of a document, loaded inside its transaction. Throws if any id is unknown. */
    async forDocument(tx: Db, ids: number[]): Promise<Map<number, DocProduct>> {
      const unique = [...new Set(ids)];
      if (unique.length === 0) return new Map();
      const list = await tx
        .select({
          id: products.id,
          code: products.code,
          name: products.name,
          unitId: products.unitId,
          unitName: units.name,
          vatExempt: products.vatExempt,
          salePrice: products.salePrice,
          wholesalePrice: products.wholesalePrice,
          consumerPrice: products.consumerPrice,
          lastCost: products.lastCost,
          isActive: products.isActive,
          unitDecimal: units.isDecimal,
        })
        .from(products)
        .innerJoin(units, eq(units.id, products.unitId))
        .where(inArray(products.id, unique));
      ensure(list.length === unique.length, 'یکی از کالاهای سند پیدا نشد');
      const alt = await tx
        .select({
          productId: productUnits.productId,
          unitId: productUnits.unitId,
          factor: productUnits.factor,
          salePrice: productUnits.salePrice,
          isDecimal: units.isDecimal,
        })
        .from(productUnits)
        .innerJoin(units, eq(units.id, productUnits.unitId))
        .where(inArray(productUnits.productId, unique));
      const out = new Map<number, DocProduct>();
      for (const { unitDecimal, ...p } of list) {
        const mine = alt.filter((u) => u.productId === p.id);
        out.set(p.id, {
          ...p,
          factors: new Map([[p.unitId, 1000], ...mine.map((u) => [u.unitId, u.factor] as [number, number])]),
          unitPrices: new Map(mine.map((u) => [u.unitId, u.salePrice])),
          wholeUnits: new Set([
            ...(unitDecimal ? [] : [p.unitId]),
            ...mine.filter((u) => !u.isDecimal).map((u) => u.unitId),
          ]),
        });
      }
      return out;
    },

    /** Purchases record the latest unit cost per base unit (used for pricing hints and reports). */
    async setLastCosts(tx: Db, costs: { productId: number; unitCost: number }[]): Promise<void> {
      for (const c of costs)
        await tx.update(products).set({ lastCost: c.unitCost }).where(eq(products.id, c.productId));
    },

    /** Units every store needs; created on first run only (renames by the store stick). */
    async ensureDefaults(): Promise<void> {
      const [existing] = await db.select({ n: count() }).from(units);
      if (existing?.n) return;
      const defaults = [
        { name: 'عدد', isDecimal: false },
        { name: 'کیلوگرم', isDecimal: true },
        { name: 'لیتر', isDecimal: true },
        { name: 'متر', isDecimal: true },
        { name: 'بسته', isDecimal: false },
        { name: 'کارتن', isDecimal: false },
      ];
      await db.insert(units).values(defaults);
    },
  };
  return module;
}

export type CatalogModule = ReturnType<typeof createCatalog>;
