// Pickers and selects bound to the API: products, parties, accounts, warehouses, funds.

import { useEffect } from 'react';
import type { Account, DetailAccount, FiscalYear } from '#contracts/accounting.ts';
import type { Product, ProductRow } from '#contracts/catalog.ts';
import type { Page } from '#contracts/common.ts';
import type { Warehouse } from '#contracts/inventory.ts';
import type { PartyOption } from '#contracts/parties.ts';
import type { BankAccount, CashBox } from '#contracts/treasury.ts';
import { formatMoney } from '#iran/money.ts';
import { normalizeFa, toEnDigits } from '#iran/text.ts';
import { fa, Picker, type PickerOption, Select } from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { useApi } from '../lib/hooks.ts';
import { CameraScanButton } from './camera-scan.tsx';

export type PickedProduct = PickerOption & { product: ProductRow };

export function ProductPicker({
  value,
  onPick,
  autoFocus,
  invalid,
  placeholder = 'نام، کد یا بارکد کالا…',
  price = 'salePrice',
}: {
  value: PickerOption | null;
  onPick: (p: PickedProduct | null) => void;
  autoFocus?: boolean;
  invalid?: boolean;
  placeholder?: string;
  price?: 'salePrice' | 'wholesalePrice' | 'lastCost';
}) {
  const option = (p: ProductRow): PickedProduct => ({
    id: p.id,
    label: p.name,
    hint: `${fa(p.code)} · ${formatMoney(p[price])}`,
    product: p,
  });
  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 grow">
        <Picker
          selected={value}
          autoFocus={autoFocus}
          invalid={invalid}
          placeholder={placeholder}
          onPick={(o) => onPick(o as PickedProduct | null)}
          search={async (q) => {
            const page = await api.get<Page<ProductRow>>('/products', { q, pageSize: 20 });
            return page.rows.map(option);
          }}
        />
      </div>
      <CameraScanButton
        onCode={async (code) => {
          const { rows } = await api.get<Page<ProductRow>>('/products', { q: code, pageSize: 5 });
          const row = rows.find((r) => r.barcode === code) ?? (rows.length === 1 ? rows[0] : undefined);
          if (!row) return { ok: false, text: `کالایی با بارکد «${code}» پیدا نشد` };
          onPick(option(row));
          return { ok: true, text: row.name };
        }}
      />
    </div>
  );
}

/** Full product (units, barcodes) for a line editor after picking. */
export const loadProduct = (id: number) => api.get<Product>(`/products/${id}`);

const ROLE_LABEL = { customer: 'مشتری', supplier: 'تأمین‌کننده', visitor: 'ویزیتور' } as const;

/** «مشتری و تأمین‌کننده» for a party picked from everyone. */
export const partyRoles = (p: Pick<PartyOption, 'isCustomer' | 'isSupplier' | 'isVisitor'>) =>
  [
    p.isCustomer && ROLE_LABEL.customer,
    p.isSupplier && ROLE_LABEL.supplier,
    p.isVisitor && ROLE_LABEL.visitor,
  ]
    .filter(Boolean)
    .join(' و ');

export function PartyPicker({
  partyRole: role,
  value,
  onPick,
  invalid,
  autoFocus,
  placeholder,
  id,
}: {
  /** `all`: anyone, each shown with their roles (a receipt or payment may be with anyone). */
  partyRole: 'customer' | 'supplier' | 'visitor' | 'all';
  value: PickerOption | null;
  onPick: (o: PickerOption | null) => void;
  invalid?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  id?: string;
}) {
  const label = role === 'all' ? 'شخص' : ROLE_LABEL[role];
  return (
    <Picker
      id={id}
      selected={value}
      onPick={onPick}
      invalid={invalid}
      autoFocus={autoFocus}
      clearable
      placeholder={placeholder ?? `جستجوی ${label} (نام، کد یا موبایل)…`}
      search={async (q) => {
        // A customer can also be found among suppliers and the other way round: one person on both
        // sides of the store, who takes on the new role with the document.
        const both = role === 'customer' || role === 'supplier';
        const [list, everyone] = await Promise.all([
          api.get<PartyOption[]>('/parties/options', { role, q }),
          both && q.trim() ? api.get<PartyOption[]>('/parties/options', { role: 'all', q }) : [],
        ]);
        const own = new Set(list.map((p) => p.id));
        return [
          ...list.map((p) => ({
            id: p.id,
            label: p.name,
            hint:
              role === 'all'
                ? `${partyRoles(p) || 'شخص'} · ${fa(p.mobile ?? p.code)}`
                : fa(p.mobile ?? p.code),
          })),
          ...everyone
            .filter((p) => !own.has(p.id) && !p.isVisitor)
            .map((p) => ({
              id: p.id,
              label: p.name,
              hint: `${partyRoles(p) || 'شخص'}؛ با این سند ${role === 'customer' ? ROLE_LABEL.customer : ROLE_LABEL.supplier} هم می‌شود`,
            })),
        ];
      }}
    />
  );
}

/** Subsidiary (معین) accounts by default: postings go there. `anyLevel` for reports. */
export function AccountPicker({
  value,
  onPick,
  invalid,
  id,
  anyLevel,
}: {
  value: number | null;
  onPick: (a: Account | null) => void;
  invalid?: boolean;
  id?: string;
  anyLevel?: boolean;
}) {
  const accounts = useApi<Account[]>('/accounts', undefined, { staleTime: 60_000 }).data ?? [];
  const leaf = accounts.filter((a) => (anyLevel || a.level === 3) && a.isActive);
  const selected = leaf.find((a) => a.id === value);
  return (
    <Picker
      id={id}
      selected={selected ? { id: selected.id, label: `${fa(selected.code)} — ${selected.name}` } : null}
      onPick={(o) => onPick(o ? (leaf.find((a) => a.id === o.id) ?? null) : null)}
      invalid={invalid}
      placeholder="کد یا نام حساب…"
      search={async (q) => {
        const code = toEnDigits(q.trim());
        const name = normalizeFa(q);
        return leaf
          .filter((a) => !code || a.code.startsWith(code) || normalizeFa(a.name).includes(name))
          .slice(0, 30)
          .map((a) => ({ id: a.id, label: `${fa(a.code)} — ${a.name}` }));
      }}
    />
  );
}

export function DetailPicker({
  kind,
  value,
  onPick,
  invalid,
}: {
  kind: string | null;
  value: PickerOption | null;
  onPick: (o: PickerOption | null) => void;
  invalid?: boolean;
}) {
  return (
    <Picker
      selected={value}
      onPick={onPick}
      invalid={invalid}
      clearable
      placeholder="تفصیلی…"
      search={async (q) =>
        (await api.get<DetailAccount[]>('/details', { kind, q }))
          .slice(0, 30)
          .map((d) => ({ id: d.id, label: d.name, hint: fa(d.code) }))
      }
    />
  );
}

export function WarehouseSelect({
  value,
  onChange,
  id,
  exclude,
}: {
  value: number | null;
  onChange: (id: number) => void;
  id?: string;
  exclude?: number | null;
}) {
  const list = useApi<Warehouse[]>('/warehouses').data ?? [];
  const first = list.find((w) => w.isActive && w.id !== exclude);
  useEffect(() => {
    if (value === null && first) onChange(first.id);
  }, [value, first, onChange]);
  return (
    <Select id={id} value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))}>
      <option value="" disabled>
        انتخاب انبار
      </option>
      {list
        .filter((w) => w.isActive && w.id !== exclude)
        .map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
    </Select>
  );
}

export function FundSelect({
  kind,
  value,
  onChange,
  id,
}: {
  kind: 'cash' | 'bank';
  value: number | null;
  onChange: (id: number | null) => void;
  id?: string;
}) {
  const cash = useApi<CashBox[]>(kind === 'cash' ? '/cash-boxes' : null).data;
  const banks = useApi<BankAccount[]>(kind === 'bank' ? '/bank-accounts' : null).data;
  const list = (kind === 'cash' ? cash : banks) ?? [];
  return (
    <Select
      id={id}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">{kind === 'cash' ? 'انتخاب صندوق' : 'انتخاب حساب بانکی'}</option>
      {list
        .filter((f) => f.isActive)
        .map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
    </Select>
  );
}

/** Empty value = the fiscal year that contains today (the server's default). */
export function FiscalYearSelect({
  value,
  onChange,
  id,
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  id?: string;
}) {
  const years = useApi<FiscalYear[]>('/fiscal-years', undefined, { staleTime: 60_000 }).data ?? [];
  return (
    <Select
      id={id}
      className="w-auto"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">سال مالی جاری</option>
      {years.map((y) => (
        <option key={y.id} value={y.id}>
          {y.title}
          {y.status === 'closed' ? ' (بسته)' : ''}
        </option>
      ))}
    </Select>
  );
}
