/**
 * Composition root: builds every module over one database and wires their dependencies. The HTTP
 * server, the CLI and the tests all start from `createSystem(db)`; no module constructs another.
 */

import { eq, or } from 'drizzle-orm';
import { createAccounting } from '#accounting/index.ts';
import { createAuth } from '#auth/index.ts';
import { type CardDriver, createCardReader } from '#cardreader/index.ts';
import { createCatalog } from '#catalog/index.ts';
import type { CardReaderConfig } from '#contracts/sales.ts';
import { DEFAULT_SETTINGS, type SetupProgress } from '#contracts/settings.ts';
import type { Db } from '#db/client.ts';
import {
  bankAccounts,
  parties as partyTable,
  products,
  purchases,
  sales as saleTable,
  stockDocs,
  users,
} from '#db/schema.ts';
import { createGateway, type DriverFor } from '#gateway/index.ts';
import { createInventory } from '#inventory/index.ts';
import { todayIso } from '#iran/jalali.ts';
import { createLoyalty, type SmsSend } from '#loyalty/index.ts';
import { createMoadian, type MoadianConnection } from '#moadian/index.ts';
import { createOnline, type MarketFetch } from '#online/index.ts';
import { createParties } from '#parties/index.ts';
import { createPurchasing } from '#purchasing/index.ts';
import { createReports } from '#reports/index.ts';
import { createSales } from '#sales/index.ts';
import { createQuotes } from '#sales/quotes.ts';
import { createSettings } from '#settings/index.ts';
import { createTreasury } from '#treasury/index.ts';
import { createVisitors } from '#visitors/index.ts';

export type SystemOptions = {
  /** Signing key and certificate for سامانه مؤدیان; without them invoices wait in the queue. */
  moadian?: MoadianConnection | null;
  /** Replaces the card reader drivers (tests). */
  cardDriver?: (config: CardReaderConfig) => CardDriver;
  /** Replaces the payment gateway drivers (tests). */
  gatewayDriver?: DriverFor;
  /** The gateway's clock (tests move time on: checks, expiry). */
  clock?: () => Date;
  /** How the store reaches the marketplace (tests pass the marketplace app's own fetch). */
  marketFetch?: MarketFetch;
  /** Sends the customer club's texts (tests pass a fake). */
  clubSms?: SmsSend;
  /** The customer club's today (tests move it: expiry, birthdays). */
  clubToday?: () => string;
};

export function createSystem(db: Db, opts: SystemOptions = {}) {
  const settings = createSettings({ db });
  const auth = createAuth({ db });
  const accounting = createAccounting({ db, settings });
  const parties = createParties({ db, accounting });
  const catalog = createCatalog({ db, settings });
  const inventory = createInventory({ db, settings, accounting });
  const treasury = createTreasury({ db, accounting });
  const gateway = createGateway({ db, settings, driverFor: opts.gatewayDriver, now: opts.clock });
  const loyalty = createLoyalty({ db, settings, parties, sms: opts.clubSms, today: opts.clubToday });
  const sales = createSales({ db, settings, accounting, catalog, inventory, parties, gateway, loyalty });
  const purchasing = createPurchasing({ db, settings, accounting, catalog, inventory, parties });
  const quotes = createQuotes({ db, settings, catalog, parties, sales });
  const visitors = createVisitors({ db, accounting, catalog, parties, sales });
  const reports = createReports({ db, accounting });
  const moadian = createMoadian({ db, settings, connection: opts.moadian });
  const cardReader = createCardReader({ db, driverFor: opts.cardDriver });
  const online = createOnline({
    db,
    settings,
    accounting,
    parties,
    sales,
    treasury,
    fetch: opts.marketFetch,
  });

  return {
    db,
    settings,
    auth,
    accounting,
    parties,
    catalog,
    inventory,
    treasury,
    sales,
    quotes,
    purchasing,
    visitors,
    reports,
    moadian,
    cardReader,
    gateway,
    online,
    loyalty,

    /** Which first-start steps the store has done (read only; each is "is there at least one…"). */
    async setupProgress(): Promise<SetupProgress> {
      const any = async (rows: Promise<unknown[]>) => (await rows).length > 0;
      const current = await settings.get();
      const store = current.store.name !== DEFAULT_SETTINGS.store.name;
      const [bank, staff, product, party, opening, purchase, sale] = await Promise.all([
        any(db.select({ id: bankAccounts.id }).from(bankAccounts).limit(1)),
        // The administrator alone is not a staff: someone else must have an account.
        db
          .select({ id: users.id })
          .from(users)
          .limit(2)
          .then((r) => r.length > 1),
        any(db.select({ id: products.id }).from(products).limit(1)),
        any(
          db
            .select({ id: partyTable.id })
            .from(partyTable)
            .where(or(eq(partyTable.isCustomer, true), eq(partyTable.isSupplier, true)))
            .limit(1),
        ),
        any(db.select({ id: stockDocs.id }).from(stockDocs).where(eq(stockDocs.kind, 'opening')).limit(1)),
        any(db.select({ id: purchases.id }).from(purchases).limit(1)),
        any(db.select({ id: saleTable.id }).from(saleTable).limit(1)),
      ]);
      return {
        store,
        bank,
        // A store one person runs has no one to add.
        users: staff || !current.features.staff,
        products: product,
        parties: party,
        stock: opening || purchase,
        sale,
      };
    },

    /**
     * Idempotent first-run setup, safe on every start: roles, the admin user, the chart of accounts,
     * the current fiscal year, units, and a first warehouse, cash box and checkout register.
     */
    async bootstrap({ adminPassword }: { adminPassword: string }): Promise<{ adminCreated: boolean }> {
      await auth.ensureDefaultRoles();
      const adminCreated = (await auth.listUsers()).length === 0;
      if (adminCreated)
        await auth.createUser(null, {
          username: 'admin',
          fullName: 'مدیر سیستم',
          roleId: await auth.roleIdByCode('admin'),
          password: adminPassword,
        });
      await accounting.seedChart();
      await accounting.fiscalYearFor(todayIso());
      await catalog.ensureDefaults();
      const warehouseId = await inventory.ensureDefaults();
      const cashBoxId = await treasury.ensureDefaults();
      await sales.ensureDefaults({ warehouseId, cashBoxId });
      return { adminCreated };
    },
  };
}

export type System = ReturnType<typeof createSystem>;
