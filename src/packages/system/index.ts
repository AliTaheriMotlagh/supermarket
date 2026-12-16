/**
 * Composition root: builds every module over one database and wires their dependencies. The HTTP
 * server, the CLI and the tests all start from `createSystem(db)`; no module constructs another.
 */
import { createAccounting } from '#accounting/index.ts';
import { createAuth } from '#auth/index.ts';
import { type CardDriver, createCardReader } from '#cardreader/index.ts';
import { createCatalog } from '#catalog/index.ts';
import type { CardReaderConfig } from '#contracts/sales.ts';
import type { Db } from '#db/client.ts';
import { createInventory } from '#inventory/index.ts';
import { todayIso } from '#iran/jalali.ts';
import { createMoadian, type MoadianConnection } from '#moadian/index.ts';
import { createParties } from '#parties/index.ts';
import { createPurchasing } from '#purchasing/index.ts';
import { createReports } from '#reports/index.ts';
import { createSales } from '#sales/index.ts';
import { createSettings } from '#settings/index.ts';
import { createTreasury } from '#treasury/index.ts';
import { createVisitors } from '#visitors/index.ts';

export type SystemOptions = {
  /** Signing key and certificate for سامانه مؤدیان; without them invoices wait in the queue. */
  moadian?: MoadianConnection | null;
  /** Replaces the card reader drivers (tests). */
  cardDriver?: (config: CardReaderConfig) => CardDriver;
};

export function createSystem(db: Db, opts: SystemOptions = {}) {
  const settings = createSettings({ db });
  const auth = createAuth({ db });
  const accounting = createAccounting({ db, settings });
  const parties = createParties({ db, accounting });
  const catalog = createCatalog({ db, settings });
  const inventory = createInventory({ db, settings, accounting });
  const treasury = createTreasury({ db, accounting });
  const sales = createSales({ db, settings, accounting, catalog, inventory, parties });
  const purchasing = createPurchasing({ db, settings, accounting, catalog, inventory, parties });
  const visitors = createVisitors({ db, accounting, catalog, parties, sales });
  const reports = createReports({ db, accounting });
  const moadian = createMoadian({ db, settings, connection: opts.moadian });
  const cardReader = createCardReader({ db, driverFor: opts.cardDriver });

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
    purchasing,
    visitors,
    reports,
    moadian,
    cardReader,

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
