/**
 * The whole database in one file: tables, keys, checks and indexes. Column names are snake_case in
 * PostgreSQL (drizzle `casing: 'snake_case'`). Conventions:
 *   - amounts are BIGINT Rial, quantities BIGINT thousandths of the base unit (docs/adr/0002, 0003);
 *   - business dates are DATE (Gregorian, shown as Jalali), instants are TIMESTAMPTZ;
 *   - documents are immutable once posted; corrections are new documents (returns, reversals).
 * Triggers, functions and trigram indexes are in migrations/0001_db_logic.sql (docs/database.md).
 */
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { MarketOrder } from '#contracts/market.ts';
import type { OnlineConfig } from '#contracts/online.ts';

const pk = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const ref = () => bigint({ mode: 'number' });
const amount = () => bigint({ mode: 'number' }).notNull().default(0);
const instant = () => timestamp({ withTimezone: true, mode: 'date' });
const now = () => instant().notNull().defaultNow();
const day = () => date({ mode: 'string' }).notNull();

// ─── System ────────────────────────────────────────────────────────────────────────────────

export const settings = pgTable('settings', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: now(),
});

/** The store's pictures (logo, stamp): small images, sent as stored. Owned by #settings. */
export const storeImages = pgTable(
  'store_images',
  {
    kind: text().primaryKey(),
    mime: text().notNull(),
    /** Base64 of the image's bytes. */
    data: text().notNull(),
    updatedAt: now(),
  },
  (t) => [check('store_images_mime', sql`${t.mime} in ('image/png', 'image/jpeg', 'image/webp')`)],
);

/** Gapless per-key counters for document numbers (row-locked inside the posting transaction). */
export const docSequences = pgTable('doc_sequences', {
  key: text().primaryKey(),
  lastValue: bigint({ mode: 'number' }).notNull().default(0),
});

/** Append-only (enforced by trigger). */
export const auditLog = pgTable(
  'audit_log',
  {
    id: pk(),
    at: now(),
    userId: ref(),
    action: text().notNull(),
    entity: text().notNull(),
    entityId: text(),
    data: jsonb(),
  },
  (t) => [index().on(t.at), index().on(t.entity, t.entityId)],
);

// ─── Identity & access ─────────────────────────────────────────────────────────────────────

export const roles = pgTable('roles', {
  id: pk(),
  code: text().notNull().unique(),
  name: text().notNull(),
  permissions: text().array().notNull().default(sql`'{}'::text[]`),
  isSystem: boolean().notNull().default(false),
});

export const users = pgTable(
  'users',
  {
    id: pk(),
    username: text().notNull(),
    fullName: text().notNull(),
    passwordHash: text().notNull(),
    roleId: ref()
      .notNull()
      .references(() => roles.id),
    /** A visitor user's own party record. */
    partyId: ref().references((): AnyPgColumn => parties.id),
    isActive: boolean().notNull().default(true),
    lastLoginAt: instant(),
    /** What the user arranged for themselves (contracts/preferences.ts): the dashboard's widgets. */
    preferences: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: now(),
  },
  (t) => [uniqueIndex('users_username_lower').on(sql`lower(${t.username})`)],
);

/** `id` is the SHA-256 of the session token; the token itself is only in the user's cookie. */
export const sessions = pgTable(
  'sessions',
  {
    id: text().primaryKey(),
    userId: ref()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: now(),
    expiresAt: instant().notNull(),
    ip: text(),
    userAgent: text(),
  },
  (t) => [index().on(t.userId), index().on(t.expiresAt)],
);

// ─── Accounting ────────────────────────────────────────────────────────────────────────────

export const fiscalYears = pgTable(
  'fiscal_years',
  {
    id: pk(),
    title: text().notNull().unique(),
    startDate: day(),
    endDate: day(),
    status: text({ enum: ['open', 'closed'] })
      .notNull()
      .default('open'),
    closedAt: instant(),
  },
  (t) => [check('fiscal_years_range', sql`${t.endDate} >= ${t.startDate}`)],
);

/** Chart of accounts: level 1 گروه, 2 کل, 3 معین. Only level 3 accounts take voucher lines. */
export const accounts = pgTable(
  'accounts',
  {
    id: pk(),
    code: text().notNull().unique(),
    name: text().notNull(),
    level: smallint().notNull(),
    parentId: ref().references((): AnyPgColumn => accounts.id),
    type: text({ enum: ['asset', 'liability', 'equity', 'revenue', 'cogs', 'expense', 'memo'] }).notNull(),
    nature: text({ enum: ['debit', 'credit', 'none'] }).notNull(),
    /** Which detail accounts (تفصیلی) lines on this account may carry; null = none. */
    detailKind: text({ enum: ['party', 'cash_box', 'bank', 'cost_center'] }),
    detailRequired: boolean().notNull().default(false),
    isActive: boolean().notNull().default(true),
    isSystem: boolean().notNull().default(false),
  },
  (t) => [
    check('accounts_level', sql`${t.level} between 1 and 3`),
    check('accounts_detail', sql`not ${t.detailRequired} or ${t.detailKind} is not null`),
    index().on(t.parentId),
  ],
);

/** Detail accounts (حساب تفصیلی): one per party, cash box, bank account or cost center. */
export const detailAccounts = pgTable(
  'detail_accounts',
  {
    id: pk(),
    code: text().notNull().unique(),
    name: text().notNull(),
    kind: text({ enum: ['party', 'cash_box', 'bank', 'cost_center'] }).notNull(),
    refId: ref(),
    isActive: boolean().notNull().default(true),
  },
  (t) => [uniqueIndex('detail_accounts_ref').on(t.kind, t.refId)],
);

/** Journal voucher (سند حسابداری). Posted vouchers are immutable and must balance (triggers). */
export const vouchers = pgTable(
  'vouchers',
  {
    id: pk(),
    fiscalYearId: ref()
      .notNull()
      .references(() => fiscalYears.id),
    number: integer().notNull(),
    date: day(),
    description: text().notNull().default(''),
    status: text({ enum: ['draft', 'posted'] })
      .notNull()
      .default('draft'),
    source: text().notNull().default('manual'),
    sourceId: ref(),
    total: amount(),
    reversalOf: ref().references((): AnyPgColumn => vouchers.id),
    createdBy: ref().references(() => users.id),
    createdAt: now(),
    postedAt: instant(),
  },
  (t) => [
    uniqueIndex().on(t.fiscalYearId, t.number),
    index().on(t.fiscalYearId, t.date),
    index().on(t.source, t.sourceId),
  ],
);

export const voucherLines = pgTable(
  'voucher_lines',
  {
    id: pk(),
    voucherId: ref()
      .notNull()
      .references(() => vouchers.id, { onDelete: 'cascade' }),
    lineNo: smallint().notNull(),
    accountId: ref()
      .notNull()
      .references(() => accounts.id),
    detailId: ref().references(() => detailAccounts.id),
    debit: amount(),
    credit: amount(),
    description: text().notNull().default(''),
  },
  (t) => [
    check(
      'voucher_lines_one_side',
      sql`${t.debit} >= 0 and ${t.credit} >= 0 and (${t.debit} = 0) <> (${t.credit} = 0)`,
    ),
    index().on(t.voucherId),
    index().on(t.accountId, t.detailId),
    index().on(t.detailId),
  ],
);

// ─── Parties ───────────────────────────────────────────────────────────────────────────────

/** Customers, suppliers and visitors (ویزیتور); one party may hold several roles. */
export const parties = pgTable(
  'parties',
  {
    id: pk(),
    code: text().notNull().unique(),
    kind: text({ enum: ['person', 'company'] })
      .notNull()
      .default('person'),
    name: text().notNull(),
    searchKey: text().notNull(),
    isCustomer: boolean().notNull().default(false),
    isSupplier: boolean().notNull().default(false),
    isVisitor: boolean().notNull().default(false),
    nationalId: text(),
    economicCode: text(),
    mobile: text(),
    phone: text(),
    address: text(),
    postalCode: text(),
    creditLimit: bigint({ mode: 'number' }),
    visitorId: ref().references((): AnyPgColumn => parties.id),
    commissionBp: integer().notNull().default(0),
    detailId: ref().references(() => detailAccounts.id),
    note: text(),
    isActive: boolean().notNull().default(true),
    createdAt: now(),
  },
  (t) => [
    index().on(t.visitorId),
    index().on(t.mobile),
    check('parties_commission', sql`${t.commissionBp} between 0 and 10000`),
  ],
);

// ─── Catalog ───────────────────────────────────────────────────────────────────────────────

export const units = pgTable('units', {
  id: pk(),
  name: text().notNull().unique(),
  isDecimal: boolean().notNull().default(false),
  /** Measurement unit code of سامانه مؤدیان (mu), e.g. 1627 for عدد. */
  taxCode: text(),
});

export const brands = pgTable('brands', {
  id: pk(),
  name: text().notNull().unique(),
});

/** Product groups; `code` is the full hierarchical code (e.g. 01 → 0103) used to code products. */
export const categories = pgTable(
  'categories',
  {
    id: pk(),
    parentId: ref().references((): AnyPgColumn => categories.id),
    code: text().notNull().unique(),
    name: text().notNull(),
    isActive: boolean().notNull().default(true),
  },
  (t) => [index().on(t.parentId)],
);

export const products = pgTable(
  'products',
  {
    id: pk(),
    code: text().notNull().unique(),
    name: text().notNull(),
    searchKey: text().notNull(),
    categoryId: ref().references(() => categories.id),
    brandId: ref().references(() => brands.id),
    unitId: ref()
      .notNull()
      .references(() => units.id),
    vatExempt: boolean().notNull().default(false),
    /** Retail price per base unit, VAT included. */
    salePrice: amount(),
    /** Wholesale price per base unit for invoices and visitor orders, VAT excluded. */
    wholesalePrice: amount(),
    /** Printed consumer price (قیمت مصرف‌کننده) per base unit. */
    consumerPrice: amount(),
    lastCost: amount(),
    minStock: amount(),
    isWeighable: boolean().notNull().default(false),
    scaleCode: integer().unique(),
    taxId: text(),
    isActive: boolean().notNull().default(true),
    /** Bumped by trigger on every change; POS terminals sync deltas by it. */
    version: bigint({ mode: 'number' }).notNull().default(0),
    createdAt: now(),
    updatedAt: now(),
  },
  (t) => [
    index().on(t.categoryId),
    index().on(t.brandId),
    index().on(t.version),
    check(
      'products_prices',
      sql`${t.salePrice} >= 0 and ${t.wholesalePrice} >= 0 and ${t.consumerPrice} >= 0`,
    ),
  ],
);

/** Alternative selling/buying units: `factor` base-unit thousandths per one of this unit. */
export const productUnits = pgTable(
  'product_units',
  {
    id: pk(),
    productId: ref()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    unitId: ref()
      .notNull()
      .references(() => units.id),
    factor: bigint({ mode: 'number' }).notNull(),
    salePrice: bigint({ mode: 'number' }),
  },
  (t) => [uniqueIndex().on(t.productId, t.unitId), check('product_units_factor', sql`${t.factor} > 0`)],
);

/** A barcode identifies exactly one product (and optionally a pack unit of it). */
export const barcodes = pgTable(
  'barcodes',
  {
    code: text().primaryKey(),
    productId: ref()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    unitId: ref().references(() => units.id),
  },
  (t) => [index().on(t.productId)],
);

export const priceChanges = pgTable(
  'price_changes',
  {
    id: pk(),
    productId: ref()
      .notNull()
      .references(() => products.id),
    field: text().notNull(),
    oldValue: bigint({ mode: 'number' }).notNull(),
    newValue: bigint({ mode: 'number' }).notNull(),
    userId: ref().references(() => users.id),
    at: now(),
  },
  (t) => [index().on(t.productId, t.at)],
);

// ─── Inventory ─────────────────────────────────────────────────────────────────────────────

export const warehouses = pgTable('warehouses', {
  id: pk(),
  code: text().notNull().unique(),
  name: text().notNull(),
  isActive: boolean().notNull().default(true),
});

/** On-hand quantity and value per warehouse; maintained ONLY by the stock_moves trigger. */
export const stockLevels = pgTable(
  'stock_levels',
  {
    warehouseId: ref()
      .notNull()
      .references(() => warehouses.id),
    productId: ref()
      .notNull()
      .references(() => products.id),
    qty: amount(),
    value: amount(),
    updatedAt: now(),
  },
  (t) => [primaryKey({ columns: [t.warehouseId, t.productId] }), index().on(t.productId)],
);

/** The inventory ledger (کاردکس): signed quantity and value per movement. Append-only. */
export const stockMoves = pgTable(
  'stock_moves',
  {
    id: pk(),
    at: now(),
    date: day(),
    warehouseId: ref()
      .notNull()
      .references(() => warehouses.id),
    productId: ref()
      .notNull()
      .references(() => products.id),
    qty: bigint({ mode: 'number' }).notNull(),
    value: bigint({ mode: 'number' }).notNull(),
    docType: text().notNull(),
    docId: ref().notNull(),
  },
  (t) => [index().on(t.productId, t.at), index().on(t.docType, t.docId), index().on(t.date)],
);

export const stockDocs = pgTable(
  'stock_docs',
  {
    id: pk(),
    number: integer().notNull(),
    kind: text({ enum: ['opening', 'adjust_in', 'adjust_out', 'transfer', 'stocktake'] }).notNull(),
    date: day(),
    warehouseId: ref()
      .notNull()
      .references(() => warehouses.id),
    toWarehouseId: ref().references(() => warehouses.id),
    status: text({ enum: ['draft', 'posted'] })
      .notNull()
      .default('posted'),
    note: text().notNull().default(''),
    voucherId: ref().references(() => vouchers.id),
    createdBy: ref().references(() => users.id),
    createdAt: now(),
  },
  (t) => [uniqueIndex().on(t.number), index().on(t.date)],
);

export const stockDocLines = pgTable(
  'stock_doc_lines',
  {
    id: pk(),
    docId: ref()
      .notNull()
      .references(() => stockDocs.id, { onDelete: 'cascade' }),
    productId: ref()
      .notNull()
      .references(() => products.id),
    /** Moved quantity; for a stocktake, the counted quantity. */
    qty: amount(),
    /** Stocktake only: quantity on the books when counting started. */
    systemQty: bigint({ mode: 'number' }),
    unitCost: bigint({ mode: 'number' }),
    value: amount(),
  },
  (t) => [uniqueIndex().on(t.docId, t.productId)],
);

// ─── Treasury ──────────────────────────────────────────────────────────────────────────────

export const cashBoxes = pgTable('cash_boxes', {
  id: pk(),
  name: text().notNull().unique(),
  detailId: ref().references(() => detailAccounts.id),
  isActive: boolean().notNull().default(true),
});

export const bankAccounts = pgTable('bank_accounts', {
  id: pk(),
  name: text().notNull().unique(),
  bankName: text().notNull(),
  accountNo: text(),
  iban: text(),
  cardNo: text(),
  detailId: ref().references(() => detailAccounts.id),
  isActive: boolean().notNull().default(true),
});

export const cheques = pgTable(
  'cheques',
  {
    id: pk(),
    direction: text({ enum: ['received', 'issued'] }).notNull(),
    sayadId: text(),
    serialNo: text().notNull(),
    bankName: text().notNull(),
    dueDate: day(),
    amount: amount(),
    /** Received: who gave it. Issued: who we paid. */
    partyId: ref()
      .notNull()
      .references(() => parties.id),
    /** Issued: our account it is drawn on. Received: the account it was deposited to. */
    bankAccountId: ref().references(() => bankAccounts.id),
    status: text().notNull(),
    endorsedToId: ref().references(() => parties.id),
    drawer: text(),
    note: text(),
    createdAt: now(),
  },
  (t) => [
    index().on(t.status, t.dueDate),
    index().on(t.partyId),
    check('cheques_amount', sql`${t.amount} > 0`),
  ],
);

export const chequeEvents = pgTable(
  'cheque_events',
  {
    id: pk(),
    chequeId: ref()
      .notNull()
      .references(() => cheques.id),
    date: day(),
    fromStatus: text(),
    toStatus: text().notNull(),
    voucherId: ref().references(() => vouchers.id),
    userId: ref().references(() => users.id),
    note: text(),
    at: now(),
  },
  (t) => [index().on(t.chequeId)],
);

/** Receipt (دریافت), payment (پرداخت) or transfer between our cash boxes and banks. */
export const treasuryDocs = pgTable(
  'treasury_docs',
  {
    id: pk(),
    number: integer().notNull(),
    kind: text({ enum: ['receipt', 'payment', 'transfer'] }).notNull(),
    date: day(),
    partyId: ref().references(() => parties.id),
    accountId: ref().references(() => accounts.id),
    amount: amount(),
    description: text().notNull().default(''),
    voucherId: ref().references(() => vouchers.id),
    createdBy: ref().references(() => users.id),
    createdAt: now(),
  },
  (t) => [uniqueIndex().on(t.kind, t.number), index().on(t.partyId), index().on(t.date)],
);

export const treasuryItems = pgTable(
  'treasury_items',
  {
    id: pk(),
    docId: ref()
      .notNull()
      .references(() => treasuryDocs.id, { onDelete: 'cascade' }),
    method: text({ enum: ['cash', 'bank', 'cheque', 'endorse'] }).notNull(),
    /** in = money comes to us, out = leaves us */
    direction: text({ enum: ['in', 'out'] }).notNull(),
    cashBoxId: ref().references(() => cashBoxes.id),
    bankAccountId: ref().references(() => bankAccounts.id),
    chequeId: ref().references(() => cheques.id),
    amount: amount(),
    reference: text(),
  },
  (t) => [index().on(t.docId), check('treasury_items_amount', sql`${t.amount} > 0`)],
);

/**
 * An expense paid on a schedule (rent, salaries, a subscription): due on `nextDate`, then recorded
 * as an ordinary payment and moved on by `everyMonths` Jalali months.
 */
export const recurringExpenses = pgTable(
  'recurring_expenses',
  {
    id: pk(),
    name: text().notNull(),
    accountId: ref()
      .notNull()
      .references(() => accounts.id),
    amount: amount(),
    method: text({ enum: ['cash', 'bank'] }).notNull(),
    cashBoxId: ref().references(() => cashBoxes.id),
    bankAccountId: ref().references(() => bankAccounts.id),
    everyMonths: smallint().notNull().default(1),
    nextDate: day(),
    isActive: boolean().notNull().default(true),
    lastDocId: ref().references(() => treasuryDocs.id),
    note: text(),
    createdBy: ref().references(() => users.id),
    createdAt: now(),
  },
  (t) => [
    index().on(t.nextDate),
    check('recurring_expenses_amount', sql`${t.amount} > 0`),
    check('recurring_expenses_every', sql`${t.everyMonths} between 1 and 12`),
  ],
);

/** A bank statement agreed with the books (مغایرت‌گیری): on `statementDate` the bank showed `statementBalance`. */
export const bankReconciliations = pgTable(
  'bank_reconciliations',
  {
    id: pk(),
    bankAccountId: ref()
      .notNull()
      .references(() => bankAccounts.id),
    statementDate: day(),
    statementBalance: bigint({ mode: 'number' }).notNull(),
    note: text(),
    createdBy: ref().references(() => users.id),
    createdAt: now(),
  },
  (t) => [index().on(t.bankAccountId, t.statementDate)],
);

/** A book line (a posted voucher line on a bank's account) that a statement showed; each only once. */
export const bankClearedLines = pgTable(
  'bank_cleared_lines',
  {
    voucherLineId: ref()
      .primaryKey()
      .references(() => voucherLines.id),
    reconciliationId: ref()
      .notNull()
      .references(() => bankReconciliations.id, { onDelete: 'cascade' }),
  },
  (t) => [index().on(t.reconciliationId)],
);

// ─── Sales ─────────────────────────────────────────────────────────────────────────────────

/** A checkout lane (صندوق فروش): where it sells from and where its cash and card money goes. */
export const registers = pgTable('registers', {
  id: pk(),
  name: text().notNull().unique(),
  warehouseId: ref()
    .notNull()
    .references(() => warehouses.id),
  cashBoxId: ref()
    .notNull()
    .references(() => cashBoxes.id),
  bankAccountId: ref().references(() => bankAccounts.id),
  isActive: boolean().notNull().default(true),
  /** How this register reaches its card reader (کارتخوان); null = card payments are keyed in by hand. */
  cardReader: jsonb().$type<{
    driver: 'simulator' | 'bridge';
    url?: string;
    terminalId?: string;
    timeoutSec?: number;
  }>(),
});

export const shifts = pgTable(
  'shifts',
  {
    id: pk(),
    registerId: ref()
      .notNull()
      .references(() => registers.id),
    userId: ref()
      .notNull()
      .references(() => users.id),
    status: text({ enum: ['open', 'closed'] })
      .notNull()
      .default('open'),
    openedAt: now(),
    closedAt: instant(),
    openingCash: amount(),
    expectedCash: bigint({ mode: 'number' }),
    countedCash: bigint({ mode: 'number' }),
    voucherId: ref().references(() => vouchers.id),
    note: text(),
  },
  (t) => [
    uniqueIndex('shifts_one_open_per_register').on(t.registerId).where(sql`status = 'open'`),
    index().on(t.userId, t.status),
  ],
);

export const sales = pgTable(
  'sales',
  {
    id: pk(),
    number: integer().notNull(),
    kind: text({ enum: ['sale', 'return'] }).notNull(),
    channel: text({ enum: ['pos', 'invoice'] }).notNull(),
    date: day(),
    at: now(),
    registerId: ref().references(() => registers.id),
    shiftId: ref().references(() => shifts.id),
    warehouseId: ref()
      .notNull()
      .references(() => warehouses.id),
    customerId: ref().references(() => parties.id),
    visitorId: ref().references(() => parties.id),
    originalSaleId: ref().references((): AnyPgColumn => sales.id),
    vatInclusive: boolean().notNull(),
    gross: amount(),
    discount: amount(),
    grossEx: amount(),
    discountEx: amount(),
    vat: amount(),
    rounding: bigint({ mode: 'number' }).notNull().default(0),
    total: amount(),
    cost: amount(),
    savings: amount(),
    change: amount(),
    clientUuid: text().unique(),
    voucherId: ref().references(() => vouchers.id),
    note: text(),
    createdBy: ref()
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    uniqueIndex().on(t.kind, t.number),
    index().on(t.date),
    index().on(t.shiftId),
    index().on(t.customerId),
    index().on(t.visitorId, t.date),
    check('sales_totals', sql`${t.total} >= 0 and ${t.cost} >= 0`),
  ],
);

export const saleLines = pgTable(
  'sale_lines',
  {
    id: pk(),
    saleId: ref()
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    lineNo: smallint().notNull(),
    productId: ref()
      .notNull()
      .references(() => products.id),
    unitId: ref()
      .notNull()
      .references(() => units.id),
    /** Base-unit thousandths per sold unit (1000 when sold in the base unit). */
    unitFactor: bigint({ mode: 'number' }).notNull(),
    /** Thousandths of the sold unit. */
    qty: bigint({ mode: 'number' }).notNull(),
    unitPrice: amount(),
    consumerPrice: amount(),
    vatRateBp: integer().notNull().default(0),
    gross: amount(),
    discount: amount(),
    grossEx: amount(),
    discountEx: amount(),
    vat: amount(),
    total: amount(),
    cost: amount(),
    returnedQty: amount(),
    originalLineId: ref().references((): AnyPgColumn => saleLines.id),
  },
  (t) => [
    index().on(t.saleId),
    index().on(t.productId),
    check('sale_lines_qty', sql`${t.qty} > 0 and ${t.returnedQty} >= 0 and ${t.returnedQty} <= ${t.qty}`),
  ],
);

export const salePayments = pgTable(
  'sale_payments',
  {
    id: pk(),
    saleId: ref()
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    method: text({ enum: ['cash', 'card', 'transfer', 'credit', 'online', 'points'] }).notNull(),
    amount: amount(),
    reference: text(),
  },
  (t) => [index().on(t.saleId), check('sale_payments_amount', sql`${t.amount} > 0`)],
);

// ─── Purchasing ────────────────────────────────────────────────────────────────────────────

export const purchases = pgTable(
  'purchases',
  {
    id: pk(),
    number: integer().notNull(),
    kind: text({ enum: ['purchase', 'return'] }).notNull(),
    date: day(),
    supplierId: ref()
      .notNull()
      .references(() => parties.id),
    warehouseId: ref()
      .notNull()
      .references(() => warehouses.id),
    supplierRef: text(),
    originalId: ref().references((): AnyPgColumn => purchases.id),
    gross: amount(),
    discount: amount(),
    vat: amount(),
    total: amount(),
    voucherId: ref().references(() => vouchers.id),
    note: text(),
    createdBy: ref()
      .notNull()
      .references(() => users.id),
    createdAt: now(),
  },
  (t) => [uniqueIndex().on(t.kind, t.number), index().on(t.supplierId), index().on(t.date)],
);

export const purchaseLines = pgTable(
  'purchase_lines',
  {
    id: pk(),
    purchaseId: ref()
      .notNull()
      .references(() => purchases.id, { onDelete: 'cascade' }),
    lineNo: smallint().notNull(),
    productId: ref()
      .notNull()
      .references(() => products.id),
    unitId: ref()
      .notNull()
      .references(() => units.id),
    unitFactor: bigint({ mode: 'number' }).notNull(),
    qty: bigint({ mode: 'number' }).notNull(),
    unitCost: amount(),
    vatRateBp: integer().notNull().default(0),
    gross: amount(),
    discount: amount(),
    vat: amount(),
    total: amount(),
  },
  (t) => [index().on(t.purchaseId), index().on(t.productId), check('purchase_lines_qty', sql`${t.qty} > 0`)],
);

/** A quote (پیش‌فاکتور): wholesale prices offered to a customer, until it becomes an invoice. */
export const quotes = pgTable(
  'quotes',
  {
    id: pk(),
    number: integer().notNull().unique(),
    date: day(),
    validUntil: date({ mode: 'string' }),
    customerId: ref()
      .notNull()
      .references(() => parties.id),
    status: text({ enum: ['open', 'invoiced', 'cancelled'] })
      .notNull()
      .default('open'),
    invoiceDiscount: amount(),
    /** Figures as offered (before tax after discounts, tax, total); an invoice from it is priced again. */
    base: amount(),
    vat: amount(),
    total: amount(),
    saleId: ref().references(() => sales.id),
    note: text(),
    createdBy: ref()
      .notNull()
      .references(() => users.id),
    createdAt: now(),
  },
  (t) => [index().on(t.customerId), index().on(t.status), index().on(t.date)],
);

export const quoteLines = pgTable(
  'quote_lines',
  {
    id: pk(),
    quoteId: ref()
      .notNull()
      .references(() => quotes.id, { onDelete: 'cascade' }),
    lineNo: smallint().notNull(),
    productId: ref()
      .notNull()
      .references(() => products.id),
    unitId: ref().references(() => units.id),
    qty: bigint({ mode: 'number' }).notNull(),
    unitPrice: amount(),
    discount: amount(),
    vat: amount(),
    total: amount(),
  },
  (t) => [index().on(t.quoteId), check('quote_lines_qty', sql`${t.qty} > 0`)],
);

// ─── Visitors (field sales) ────────────────────────────────────────────────────────────────

export const salesOrders = pgTable(
  'sales_orders',
  {
    id: pk(),
    number: integer().notNull().unique(),
    date: day(),
    visitorId: ref()
      .notNull()
      .references(() => parties.id),
    customerId: ref()
      .notNull()
      .references(() => parties.id),
    status: text({ enum: ['submitted', 'approved', 'invoiced', 'rejected', 'cancelled'] })
      .notNull()
      .default('submitted'),
    total: amount(),
    saleId: ref().references(() => sales.id),
    note: text(),
    decisionNote: text(),
    createdBy: ref()
      .notNull()
      .references(() => users.id),
    decidedBy: ref().references(() => users.id),
    decidedAt: instant(),
    createdAt: now(),
  },
  (t) => [index().on(t.visitorId, t.status), index().on(t.customerId), index().on(t.status)],
);

export const salesOrderLines = pgTable(
  'sales_order_lines',
  {
    id: pk(),
    orderId: ref()
      .notNull()
      .references(() => salesOrders.id, { onDelete: 'cascade' }),
    lineNo: smallint().notNull(),
    productId: ref()
      .notNull()
      .references(() => products.id),
    unitId: ref().references(() => units.id),
    qty: bigint({ mode: 'number' }).notNull(),
    unitPrice: amount(),
    discount: amount(),
    total: amount(),
  },
  (t) => [index().on(t.orderId)],
);

/** Commission posted for a visitor and period (prevents paying the same period twice). */
export const commissionRuns = pgTable(
  'commission_runs',
  {
    id: pk(),
    visitorId: ref()
      .notNull()
      .references(() => parties.id),
    fromDate: day(),
    toDate: day(),
    netSales: amount(),
    rateBp: integer().notNull(),
    amount: amount(),
    voucherId: ref().references(() => vouchers.id),
    createdBy: ref().references(() => users.id),
    createdAt: now(),
  },
  (t) => [index().on(t.visitorId, t.fromDate)],
);

// ─── سامانه مؤدیان ─────────────────────────────────────────────────────────────────────────

/** The electronic invoice sent to سامانه مؤدیان for a sale or a return, and its fate. */
export const taxInvoices = pgTable(
  'tax_invoices',
  {
    id: pk(),
    saleId: ref()
      .notNull()
      .references(() => sales.id),
    /** ins: 1 original, 3 cancellation, 4 return from sale. */
    subject: smallint().notNull(),
    /** inty: 1 with buyer identity, 2 buyer optional. */
    invoiceType: smallint().notNull(),
    serial: bigint({ mode: 'number' }).notNull().unique(),
    taxid: text().notNull().unique(),
    irtaxid: text(),
    /** Invoice time in milliseconds since 1970 (part of the tax id). */
    indatim: bigint({ mode: 'number' }).notNull(),
    status: text({ enum: ['queued', 'sent', 'success', 'failed'] })
      .notNull()
      .default('queued'),
    /** requestTraceId of the last send. */
    uid: text().notNull().unique(),
    referenceNumber: text(),
    payload: text(),
    errors: jsonb().$type<string[]>().notNull().default([]),
    warnings: jsonb().$type<string[]>().notNull().default([]),
    attempts: integer().notNull().default(0),
    createdAt: now(),
    sentAt: instant(),
    decidedAt: instant(),
  },
  (t) => [uniqueIndex().on(t.saleId), index().on(t.status)],
);

/** Every request sent to a register's card reader, approved or not: the trail for disputes. */
/**
 * Payments by QR code through the internet gateway (#gateway). A row is the store's request; it is
 * verified with the gateway only while the register still wants it, and a receipt claims it once.
 */
export const onlinePayments = pgTable(
  'online_payments',
  {
    id: pk(),
    clientUuid: text().notNull().unique(),
    provider: text({ enum: ['zarinpal', 'simulator'] }).notNull(),
    sandbox: boolean().notNull().default(false),
    registerId: ref().references(() => registers.id),
    shiftId: ref().references(() => shifts.id),
    /** The account the gateway settles into, as set when the payment started. */
    bankAccountId: ref()
      .notNull()
      .references(() => bankAccounts.id),
    amount: amount(),
    status: text({ enum: ['pending', 'paid', 'failed', 'expired', 'cancelled'] })
      .notNull()
      .default('pending'),
    /** The gateway's id of the request (Authority). */
    authority: text().unique(),
    payUrl: text(),
    refId: text(),
    cardPan: text(),
    message: text(),
    createdBy: ref().references(() => users.id),
    createdAt: now(),
    expiresAt: instant().notNull(),
    checkedAt: instant(),
    paidAt: instant(),
    /** The receipt that took this payment; one receipt per payment. */
    saleId: ref()
      .unique()
      .references(() => sales.id),
  },
  (t) => [
    index().on(t.shiftId),
    index().on(t.status),
    check('online_payments_amount', sql`${t.amount} > 0`),
    check('online_payments_paid', sql`${t.status} <> 'paid' or ${t.refId} is not null`),
  ],
);

export const cardTransactions = pgTable(
  'card_transactions',
  {
    id: pk(),
    clientUuid: text().notNull().unique(),
    registerId: ref()
      .notNull()
      .references(() => registers.id),
    shiftId: ref().references(() => shifts.id),
    amount: amount(),
    status: text({ enum: ['pending', 'approved', 'declined', 'error'] })
      .notNull()
      .default('pending'),
    /** شماره مرجع (RRN) of an approved payment. */
    rrn: text(),
    trace: text(),
    maskedPan: text(),
    terminalId: text(),
    message: text(),
    createdBy: ref()
      .notNull()
      .references(() => users.id),
    at: now(),
  },
  (t) => [index().on(t.shiftId)],
);

// ─── فروشگاه اینترنتی: this store on a marketplace (docs/adr/0012) ─────────────────────────────

/** The connection to the marketplace and what the shop page says. One row (id 1). */
export const onlineShop = pgTable(
  'online_shop',
  {
    id: integer().primaryKey().default(1),
    marketUrl: text(),
    /** The marketplace's key for this store: shown to nobody, sent with every call. */
    storeKey: text(),
    storeUrl: text(),
    config: jsonb().$type<OnlineConfig>().notNull(),
    /** The cover picture of the shop page (base64), apart from the printed logo. */
    cover: text(),
    coverMime: text(),
    /** Position in the marketplace's order feed. */
    cursor: bigint({ mode: 'number' }).notNull().default(0),
    /** Hash of the profile and of the discount codes last sent: resent only when changed. */
    profileHash: text(),
    couponsHash: text(),
    /** The customer account delivered online orders are invoiced to. */
    partyId: ref().references(() => parties.id),
    connectedAt: instant(),
    lastSyncAt: instant(),
    lastError: text(),
    updatedAt: now(),
  },
  (t) => [check('online_shop_single', sql`${t.id} = 1`)],
);

/** Products chosen for the shop page, with what only the shop page shows. */
export const onlineProducts = pgTable(
  'online_products',
  {
    productId: ref()
      .primaryKey()
      .references(() => products.id),
    published: boolean().notNull().default(false),
    description: text(),
    photo: text(),
    photoMime: text(),
    photoHash: text(),
    photoSent: boolean().notNull().default(false),
    /** Hash of the listing the marketplace holds; null = it holds none. */
    sentHash: text(),
    updatedAt: now(),
  },
  (t) => [index().on(t.published)],
);

/** Orders from the marketplace, as last heard. */
export const onlineOrders = pgTable(
  'online_orders',
  {
    id: text().primaryKey(),
    number: text().notNull(),
    status: text().notNull(),
    order: jsonb().$type<MarketOrder>().notNull(),
    placedAt: instant().notNull(),
    receivedAt: now(),
    /** The invoice of the delivered order. */
    saleId: ref()
      .unique()
      .references(() => sales.id),
    updatedAt: now(),
  },
  (t) => [index().on(t.status), index().on(t.placedAt)],
);

/** Receipts and invoices handed to buyers as links (فاکتور آنلاین). */
export const sharedReceipts = pgTable('shared_receipts', {
  saleId: ref()
    .primaryKey()
    .references(() => sales.id),
  token: text().notNull().unique(),
  url: text().notNull(),
  sentTo: text(),
  sentAt: instant(),
  createdAt: now(),
});

// ─── Customer club (باشگاه مشتریان) ────────────────────────────────────────────────────────────

/** Customers who joined the club. Their name and mobile stay on the party. */
export const clubMembers = pgTable(
  'club_members',
  {
    partyId: ref()
      .primaryKey()
      .references(() => parties.id),
    joinedAt: now(),
    /** Jalali month and day, «MM-DD»: the birthday gift comes on that day. */
    birthday: text(),
    /** No advertising texts (the member sent لغو۱۱ or asked at the register). */
    smsOptOut: boolean().notNull().default(false),
    /** The last Jalali year the birthday gift was given, so it comes once a year. */
    birthdayYear: integer(),
    joinedBy: ref(),
  },
  (t) => [index().on(t.joinedAt)],
);

/**
 * Every point earned or spent, append-only: a member's balance is the sum. A sale earns and spends
 * at most once (unique per sale and kind), so a retried sale never doubles them.
 */
export const clubPoints = pgTable(
  'club_points',
  {
    id: pk(),
    partyId: ref()
      .notNull()
      .references(() => parties.id),
    kind: text({
      enum: ['earn', 'redeem', 'refund', 'reverse', 'expire', 'adjust', 'welcome', 'birthday'],
    }).notNull(),
    points: integer().notNull(),
    /** Rial the points paid (spending) or gave back (a return). */
    amount: amount(),
    saleId: ref().references(() => sales.id),
    /** When the points of a grant lapse; null for spending and for points that never lapse. */
    expiresOn: date({ mode: 'string' }),
    note: text(),
    createdBy: ref(),
    createdAt: now(),
  },
  (t) => [
    index().on(t.partyId, t.createdAt),
    uniqueIndex().on(t.saleId, t.kind),
    index().on(t.expiresOn),
    check('club_points_nonzero', sql`${t.points} <> 0`),
  ],
);

/** The store's own SMS panel for club texts; the key never leaves the server. */
export const clubSms = pgTable(
  'club_sms',
  {
    id: integer().primaryKey().default(1),
    provider: text({ enum: ['none', 'kavenegar'] })
      .notNull()
      .default('none'),
    apiKey: text(),
    sender: text().notNull().default(''),
    updatedAt: now(),
  },
  (t) => [check('club_sms_single', sql`${t.id} = 1`)],
);

/** Texts sent to a group of members. */
export const clubCampaigns = pgTable(
  'club_campaigns',
  {
    id: pk(),
    segment: text().notNull(),
    text: text().notNull(),
    recipients: integer().notNull().default(0),
    sent: integer().notNull().default(0),
    failed: integer().notNull().default(0),
    createdBy: ref(),
    createdAt: now(),
  },
  (t) => [index().on(t.createdAt)],
);
