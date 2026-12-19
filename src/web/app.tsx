// Every screen and its address. Pages load on first visit (one chunk per area), so the register and
// the visitor app stay small.
import { type ComponentType, useEffect } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { RouteError } from './components/route-error.tsx';
import { AppShell } from './layout/app-shell.tsx';
import { freshLoad } from './lib/fresh-load.ts';
import { useSettings } from './lib/hooks.ts';
import { homeFor } from './lib/nav.ts';
import { prefetchScreens } from './lib/prefetch.ts';
import { useSession } from './lib/session.tsx';
import { needsWelcome, WELCOME_LATER } from './pages/welcome-state.ts';

type Module = Record<string, unknown>;
// A screen whose code is gone after an update reloads the page once (fresh-load.ts).
const page = (load: () => Promise<Module>, name: string) => {
  const fresh = freshLoad(load);
  return async () => {
    const Component = (await fresh())[name] as ComponentType | undefined;
    if (!Component) throw new Error(`screen ${name} is missing`);
    return { Component };
  };
};

const sales = () => import('./pages/sales.tsx');
const quotes = () => import('./pages/quotes.tsx');
const recurring = () => import('./pages/recurring.tsx');
const reconcile = () => import('./pages/reconcile.tsx');
const files = () => import('./pages/files.tsx');
const visitors = () => import('./pages/visitors.tsx');
const catalog = () => import('./pages/catalog.tsx');
const inventory = () => import('./pages/inventory.tsx');
const purchasing = () => import('./pages/purchasing.tsx');
const parties = () => import('./pages/parties.tsx');
const treasury = () => import('./pages/treasury.tsx');
const accounting = () => import('./pages/accounting.tsx');
const reports = () => import('./pages/reports.tsx');
const finance = () => import('./pages/reports-finance.tsx');
const admin = () => import('./pages/admin.tsx');
const audit = () => import('./pages/audit.tsx');
const printSettings = () => import('./pages/print-settings.tsx');
const moadian = () => import('./pages/moadian.tsx');
const online = () => import('./pages/online.tsx');
const onlineProducts = () => import('./pages/online-products.tsx');
const onlineSettings = () => import('./pages/online-settings.tsx');
const club = () => import('./pages/club.tsx');
const print = () => import('./print/print-pages.tsx');

/**
 * The back office's most used screens, fetched while the computer is idle after it opens, so the
 * first visit to each is as quick as the next (a store PC over the network, a slow disk). The
 * register's computer, which never opens the back office, fetches none of them.
 */
const OFTEN = [sales, catalog, parties, inventory, purchasing, treasury, accounting, reports, finance];

function Shell() {
  useEffect(() => prefetchScreens(OFTEN), []);
  return <AppShell />;
}

/** The start page: a new store's owner goes through the setup wizard first (welcome-state.ts). */
function Home() {
  const { can } = useSession();
  const settings = useSettings();
  const owner = can('settings.manage');
  if (owner && !settings) return null;
  const welcome = !!settings && needsWelcome(owner, settings, localStorage.getItem(WELCOME_LATER) === '1');
  return <Navigate to={welcome ? '/welcome' : homeFor(can)} replace />;
}

const router = createBrowserRouter([
  {
    ErrorBoundary: RouteError,
    children: [
      { path: '/pos', lazy: page(() => import('./pos/pos-page.tsx'), 'PosPage') },
      { path: '/welcome', lazy: page(() => import('./pages/welcome.tsx'), 'WelcomePage') },
      {
        path: '/customer-display',
        lazy: page(() => import('./pages/customer-display.tsx'), 'CustomerDisplayPage'),
      },
      { path: '/visitor', lazy: page(() => import('./visitor/visitor-app.tsx'), 'VisitorApp') },
      { path: '/print/sale/:id', lazy: page(print, 'SalePrint') },
      { path: '/print/quote/:id', lazy: page(print, 'QuotePrint') },
      { path: '/print/purchase/:id', lazy: page(print, 'PurchasePrint') },
      { path: '/print/labels', lazy: page(print, 'LabelsPrint') },
      { path: '/print/voucher/:id', lazy: page(print, 'VoucherPrint') },
      { path: '/print/shift/:id', lazy: page(print, 'ShiftPrint') },
      { path: '/print/online-order/:id', lazy: page(print, 'OnlineOrderPrint') },
      { path: '/print/treasury/:id', lazy: page(print, 'TreasuryPrint') },
      { path: '/print/test/:kind', lazy: page(print, 'TestPrint') },
      { path: '/print/table', lazy: page(print, 'TablePrint') },
      { path: '/print/sample/:kind', lazy: page(print, 'SamplePrint') },
      {
        path: '/',
        Component: Shell,
        children: [
          { index: true, Component: Home },
          { path: 'dashboard', lazy: page(() => import('./pages/dashboard.tsx'), 'DashboardPage') },
          { path: 'sales', lazy: page(sales, 'SalesPage') },
          { path: 'sales/invoice', lazy: page(sales, 'InvoicePage') },
          { path: 'sales/:id', lazy: page(sales, 'SalePage') },
          { path: 'quotes', lazy: page(quotes, 'QuotesPage') },
          { path: 'quotes/new', lazy: page(quotes, 'QuoteFormPage') },
          { path: 'quotes/:id', lazy: page(quotes, 'QuotePage') },
          { path: 'quotes/:id/edit', lazy: page(quotes, 'QuoteFormPage') },
          { path: 'shifts', lazy: page(sales, 'ShiftsPage') },
          { path: 'orders', lazy: page(visitors, 'OrdersPage') },
          { path: 'online', lazy: page(online, 'OnlineOrdersPage') },
          { path: 'online/products', lazy: page(onlineProducts, 'OnlineProductsPage') },
          { path: 'online/settings', lazy: page(onlineSettings, 'OnlineSettingsPage') },
          { path: 'club', lazy: page(club, 'ClubPage') },
          { path: 'club/settings', lazy: page(club, 'ClubSettingsPage') },
          { path: 'club/campaigns', lazy: page(club, 'ClubCampaignsPage') },
          { path: 'club/:id', lazy: page(club, 'ClubMemberPage') },
          { path: 'commissions', lazy: page(visitors, 'CommissionsPage') },
          { path: 'products', lazy: page(catalog, 'ProductsPage') },
          {
            path: 'products/import',
            lazy: page(() => import('./pages/import-products.tsx'), 'ImportProductsPage'),
          },
          { path: 'products/:id', lazy: page(catalog, 'ProductPage') },
          { path: 'categories', lazy: page(catalog, 'CategoriesPage') },
          { path: 'catalog-setup', lazy: page(catalog, 'CatalogSetupPage') },
          { path: 'bulk-price', lazy: page(catalog, 'BulkPricePage') },
          { path: 'labels', lazy: page(catalog, 'LabelsPage') },
          { path: 'stock', lazy: page(inventory, 'StockPage') },
          { path: 'kardex', lazy: page(inventory, 'KardexPage') },
          { path: 'stock-docs', lazy: page(inventory, 'StockDocsPage') },
          { path: 'stock-docs/:id', lazy: page(inventory, 'StockDocPage') },
          { path: 'stocktakes', lazy: page(inventory, 'StocktakesPage') },
          { path: 'warehouses', lazy: page(inventory, 'WarehousesPage') },
          { path: 'purchases', lazy: page(purchasing, 'PurchasesPage') },
          { path: 'purchases/:id', lazy: page(purchasing, 'PurchasePage') },
          { path: 'parties', lazy: page(parties, 'PartiesPage') },
          {
            path: 'parties/import',
            lazy: page(() => import('./pages/import-parties.tsx'), 'ImportPartiesPage'),
          },
          { path: 'parties/:id', lazy: page(parties, 'PartyPage') },
          { path: 'funds', lazy: page(treasury, 'FundsPage') },
          { path: 'treasury', lazy: page(treasury, 'TreasuryPage') },
          { path: 'treasury/:id', lazy: page(treasury, 'TreasuryDocPage') },
          { path: 'cheques', lazy: page(treasury, 'ChequesPage') },
          { path: 'recurring-expenses', lazy: page(recurring, 'RecurringExpensesPage') },
          { path: 'bank-reconciliation', lazy: page(reconcile, 'BankReconciliationPage') },
          { path: 'files', lazy: page(files, 'FilesPage') },
          { path: 'vouchers', lazy: page(accounting, 'VouchersPage') },
          { path: 'vouchers/:id', lazy: page(accounting, 'VoucherPage') },
          { path: 'accounts', lazy: page(accounting, 'AccountsPage') },
          { path: 'trial-balance', lazy: page(accounting, 'TrialBalancePage') },
          { path: 'ledger', lazy: page(accounting, 'LedgerPage') },
          { path: 'statements', lazy: page(accounting, 'StatementsPage') },
          { path: 'fiscal-years', lazy: page(accounting, 'FiscalYearsPage') },
          { path: 'moadian', lazy: page(moadian, 'MoadianPage') },
          { path: 'reports', lazy: page(reports, 'ReportsHubPage') },
          { path: 'reports/sales', lazy: page(reports, 'SalesReportsPage') },
          { path: 'reports/daily', lazy: page(reports, 'DailyReportPage') },
          { path: 'reports/purchases', lazy: page(reports, 'PurchasesReportPage') },
          { path: 'reports/vat', lazy: page(reports, 'VatReportPage') },
          { path: 'reports/valuation', lazy: page(reports, 'ValuationPage') },
          { path: 'reports/dead-stock', lazy: page(reports, 'DeadStockPage') },
          { path: 'reports/aging', lazy: page(finance, 'AgingPage') },
          { path: 'reports/people', lazy: page(finance, 'PeopleReportPage') },
          { path: 'reports/cash-flow', lazy: page(finance, 'CashFlowPage') },
          { path: 'reports/pnl', lazy: page(finance, 'PnlMonthlyPage') },
          { path: 'reports/expenses', lazy: page(finance, 'ExpensesReportPage') },
          { path: 'reports/journal', lazy: page(finance, 'JournalPage') },
          { path: 'settings', lazy: page(admin, 'SettingsPage') },
          { path: 'print-settings', lazy: page(printSettings, 'PrintSettingsPage') },
          { path: 'registers', lazy: page(admin, 'RegistersPage') },
          { path: 'users', lazy: page(admin, 'UsersPage') },
          { path: 'audit', lazy: page(audit, 'AuditPage') },
          { path: 'devices', lazy: page(() => import('./pages/devices.tsx'), 'DevicesPage') },
          { path: 'no-access', lazy: page(admin, 'NoAccessPage') },
          { path: '*', lazy: page(admin, 'NotFoundPage') },
        ],
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
