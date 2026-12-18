// «دریافت وجه» and «پرداخت وجه»: money in from a customer (or anyone), money out to a supplier (or
// an expense). One row per way the money moves: cash into a cash box, a card reader or transfer into
// a bank account, a Sayad cheque, or handing on a cheque received earlier. The form checks itself with
// the server's own contract before sending, so mistakes show on their fields at once.

import { ArrowLeftRight, Banknote, Landmark, Plus, ScrollText, Trash2, Wallet } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { Page } from '#contracts/common.ts';
import type { Party } from '#contracts/parties.ts';
import { type BankAccount, type CashBox, type Cheque, TreasuryDocInput } from '#contracts/treasury.ts';
import { todayIso } from '#iran/jalali.ts';
import { toEnDigits } from '#iran/text.ts';
import { BANK_NAMES } from '#iran/validators.ts';
import { amountToWords } from '#iran/words.ts';
import {
  Alert,
  Amount,
  Button,
  Card,
  DateInput,
  Field,
  fa,
  IconButton,
  MoneyInput,
  PageHeader,
  type PickerOption,
  Segmented,
  Select,
  TextInput,
} from '#ui/index.ts';
import { BackLink } from '../components/page.tsx';
import { AccountPicker, FundSelect, PartyPicker, partyRoles } from '../components/pickers.tsx';
import { useAfterCreate } from '../lib/after-create.ts';
import { api } from '../lib/api.ts';
import { useAction, useApi, useSettings } from '../lib/hooks.ts';
import { fieldErrors } from '../lib/validate.ts';
import { Balance } from './parties.tsx';
import {
  balanceAfter,
  type Defaults,
  fillTo,
  type Kind,
  METHOD_LABEL,
  type Method,
  methodsFor,
  newRow,
  type Row,
  rowAmount,
  sayadGroups,
  settleAmount,
  type Target,
  toInput,
  totalOf,
} from './treasury-model.ts';

const METHOD_ICON: Record<Method, typeof Banknote> = {
  cash: Banknote,
  bank: Landmark,
  cheque: ScrollText,
  endorse: ArrowLeftRight,
};
const METHOD_SHORT: Record<Method, string> = { cash: 'نقد', bank: 'بانکی', cheque: 'چک', endorse: 'خرج چک' };
const WORD = { receipt: 'دریافت', payment: 'پرداخت' } as const;

export function TreasuryForm({ kind }: { kind: Kind }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const urlParty = Number(params.get('party')) || null;
  const cash = useApi<CashBox[]>('/cash-boxes').data;
  const banks = useApi<BankAccount[]>('/bank-accounts').data;
  const defaults = useMemo<Defaults>(
    () => ({
      cashBoxId: cash?.find((c) => c.isActive)?.id ?? null,
      bankAccountId: banks?.find((b) => b.isActive)?.id ?? null,
      bankName: '',
    }),
    [cash, banks],
  );
  const [target, setTarget] = useState<Target>(params.get('target') === 'account' ? 'account' : 'party');
  const [party, setParty] = useState<PickerOption | null>(urlParty ? { id: urlParty, label: '' } : null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(todayIso());
  const [description, setDescription] = useState('');
  const [rows, setRows] = useState<Row[]>(() => [newRow('cash', defaults)]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const root = useRef<HTMLDivElement>(null);

  // The usual cash box and bank account arrive after the first paint: fill rows still without one.
  useEffect(() => {
    setRows((rs) =>
      rs.map((r) => {
        if (r.method === 'cash' && r.cashBoxId === null && defaults.cashBoxId)
          return { ...r, cashBoxId: defaults.cashBoxId };
        if (
          (r.method === 'bank' || r.method === 'cheque') &&
          r.bankAccountId === null &&
          defaults.bankAccountId
        )
          return { ...r, bankAccountId: defaults.bankAccountId };
        return r;
      }),
    );
  }, [defaults.cashBoxId, defaults.bankAccountId]);

  const detail = useApi<Party>(target === 'party' && party ? `/parties/${party.id}` : null).data;
  const inHandRows =
    useApi<Page<Cheque>>(kind === 'payment' ? '/cheques' : null, {
      direction: 'received',
      status: 'in_hand',
      pageSize: 200,
    }).data?.rows ?? [];
  const methods = methodsFor(kind, target, useSettings()?.features.cheques ?? true);
  const total = totalOf(rows, inHandRows);
  const settle = detail ? settleAmount(kind, detail.balance) : 0;
  const bankNameOf = (id: number) => banks?.find((b) => b.id === id)?.bankName;

  const body = {
    kind,
    date,
    description,
    partyId: target === 'party' ? (party?.id ?? null) : null,
    accountId: target === 'account' ? accountId : null,
    items: rows.map((r) => toInput(r, kind, bankNameOf)),
  };
  const created = useAfterCreate();
  const save = useAction(() => api.post<{ id: number }>('/treasury-docs', body), {
    onSuccess: (r) => created({ noun: WORD[kind], list: '/treasury', open: `/treasury/${r.id}` }),
    onError: (e) => setErrors(e.fields),
  });
  const submit = () => {
    if (save.isPending) return;
    // The contract's «one of party or account» rule runs only once every field is valid: ask for the
    // missing one together with the rest.
    const bad = { ...fieldErrors(TreasuryDocInput, body) };
    if (target === 'party' && !party) bad.partyId ??= 'شخص را انتخاب کنید';
    if (target === 'account' && !accountId) bad.accountId ??= 'حساب را انتخاب کنید';
    setErrors(bad);
    if (!Object.keys(bad).length) save.mutate(undefined);
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'KeyS')) {
        e.preventDefault();
        submitRef.current();
      }
    };
    // On the document, so it runs before the shell's own Ctrl+S (on the window) and stops it.
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  // After a failed save the first field with a problem takes the focus.
  useEffect(() => {
    if (Object.keys(errors).length)
      root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus({ preventScroll: false });
  }, [errors]);

  const clear = (...keys: string[]) =>
    setErrors((e) =>
      keys.some((k) => k in e) ? Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))) : e,
    );
  const patch = (key: number, n: number, p: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? ({ ...r, ...p } as Row) : r)));
    const prefix = `items.${n}.`;
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith(prefix))));
  };
  const switchMethod = (r: Row, n: number, m: Method) => {
    const amount = r.method === 'endorse' ? null : r.amount;
    const next = { ...newRow(m, defaults, m === 'endorse' ? null : amount), key: r.key } as Row;
    setRows((rs) => rs.map((x) => (x.key === r.key ? next : x)));
    clear(...Object.keys(errors).filter((k) => k.startsWith(`items.${n}.`)));
  };
  const addRow = () => {
    const remaining = settle > total ? settle - total : null;
    const used = new Set(rows.map((r) => r.method));
    const m = methods.find((x) => !used.has(x) && x !== 'endorse') ?? 'cash';
    setRows((rs) => [...rs, newRow(m, defaults, remaining)]);
  };
  const settleAll = () => {
    setRows((rs) => fillTo(rs, settle, inHandRows));
    clear('items');
  };
  const pickTarget = (t: Target) => {
    setTarget(t);
    // Cheques need a person: an account target keeps only cash and bank rows.
    if (t === 'account')
      setRows((rs) => {
        const kept = rs.filter((r) => r.method === 'cash' || r.method === 'bank');
        return kept.length ? kept : [newRow('cash', defaults)];
      });
    setErrors({});
  };

  const who = kind === 'receipt' ? 'از چه کسی؟' : 'به چه کسی؟';
  const partyError = errors.partyId ?? (target === 'party' ? errors[''] : undefined);
  const accountError = errors.accountId ?? (target === 'account' ? errors[''] : undefined);
  const otherErrors = Object.entries(errors).filter(
    ([k]) => !(k === '' || k === 'partyId' || k === 'accountId' || k === 'date' || k.startsWith('items.')),
  );

  return (
    <div ref={root}>
      <PageHeader
        back={<BackLink to="/treasury">دریافت و پرداخت</BackLink>}
        title={kind === 'receipt' ? 'دریافت وجه' : 'پرداخت وجه'}
        subtitle={
          kind === 'receipt'
            ? 'پولی که از مشتری یا هر شخص دیگری می‌گیرید: نقد، کارتخوان، واریز یا چک.'
            : 'پولی که به تأمین‌کننده یا بابت هزینه می‌دهید: نقد، انتقال بانکی، چک یا خرج چک مشتری.'
        }
        actions={
          <Segmented
            label="نوع سند"
            size="sm"
            value={kind}
            onChange={(k) => nav(`/treasury/new?kind=${k}`, { replace: true })}
            options={[
              { value: 'receipt', label: 'دریافت' },
              { value: 'payment', label: 'پرداخت' },
            ]}
          />
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title={who} icon={<Wallet className="size-5" />}>
            <div className="flex flex-col gap-4">
              <Segmented
                label="طرف حساب"
                fill
                className="sm:inline-flex sm:w-auto"
                value={target}
                onChange={pickTarget}
                options={[
                  { value: 'party', label: 'شخص' },
                  {
                    value: 'account',
                    label: kind === 'receipt' ? 'درآمد یا حساب دیگر' : 'هزینه یا حساب دیگر',
                  },
                ]}
              />
              {target === 'party' ? (
                <Field label="شخص" required error={partyError}>
                  {(id) => (
                    <PartyPicker
                      id={id}
                      partyRole="all"
                      value={party ? { id: party.id, label: party.label || detail?.name || '…' } : null}
                      onPick={(o) => {
                        setParty(o);
                        clear('partyId', '');
                      }}
                      invalid={!!partyError}
                      autoFocus={!urlParty}
                    />
                  )}
                </Field>
              ) : (
                <Field
                  label={kind === 'receipt' ? 'حساب درآمد یا طرف مقابل' : 'حساب هزینه یا طرف مقابل'}
                  required
                  error={accountError}
                  hint="مثلاً اجاره، قبض برق، حقوق یا درآمد متفرقه"
                >
                  {(id) => (
                    <AccountPicker
                      id={id}
                      value={accountId}
                      invalid={!!accountError}
                      onPick={(a) => {
                        setAccountId(a?.id ?? null);
                        clear('accountId', '');
                      }}
                    />
                  )}
                </Field>
              )}
              {target === 'party' && detail && (
                <PartyStrip party={detail} kind={kind} settle={settle} onSettle={settleAll} />
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
                <Field label="تاریخ" error={errors.date}>
                  {(id) => <DateInput id={id} value={date} onChange={setDate} invalid={!!errors.date} />}
                </Field>
                <Field label="شرح" hint="اختیاری">
                  {(id) => (
                    <TextInput
                      id={id}
                      value={description}
                      placeholder={
                        kind === 'receipt' ? 'مثلاً تسویه فاکتور ۱۲۴' : 'مثلاً تسویه خرید هفته گذشته'
                      }
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  )}
                </Field>
              </div>
            </div>
          </Card>

          <Card
            title={kind === 'receipt' ? 'روش دریافت' : 'روش پرداخت'}
            subtitle={rows.length > 1 ? `${fa(rows.length)} روش` : 'برای پرداخت ترکیبی، روش دیگری اضافه کنید'}
            actions={
              <Button variant="soft" size="sm" icon={<Plus />} onClick={addRow}>
                روش دیگر
              </Button>
            }
          >
            <ul className="flex flex-col gap-3">
              {rows.map((r, n) => (
                <RowEditor
                  key={r.key}
                  row={r}
                  n={n}
                  kind={kind}
                  methods={methods}
                  errors={errors}
                  inHand={inHandRows}
                  removable={rows.length > 1}
                  onMethod={(m) => switchMethod(r, n, m)}
                  onPatch={(p) => patch(r.key, n, p)}
                  onRemove={() => {
                    setRows((rs) => rs.filter((x) => x.key !== r.key));
                    setErrors({});
                  }}
                />
              ))}
            </ul>
            {errors.items && <p className="mt-3 text-sm text-bad-ink">{errors.items}</p>}
          </Card>
          {otherErrors.length > 0 && (
            <Alert tone="bad" title="ثبت نشد">
              {otherErrors.map(([, m]) => m).join('، ')}
            </Alert>
          )}
        </div>

        <aside className="lg:sticky lg:top-4">
          <Card>
            <div className="flex flex-col gap-3">
              <div>
                <p className="text-sm text-ink-2">جمع {WORD[kind]}</p>
                <p className="mt-1 text-3xl font-extrabold" data-testid="treasury-total">
                  <Amount rial={total} label />
                </p>
                <p className="mt-1 min-h-4 text-xs text-ink-3">{total > 0 ? amountToWords(total) : ' '}</p>
              </div>
              {target === 'party' && detail && (
                <dl className="grid grid-cols-2 gap-2 rounded-lg bg-surface-2 p-3 text-sm">
                  <dt className="text-ink-2">مانده فعلی</dt>
                  <dd className="text-end">
                    <Balance rial={detail.balance} />
                  </dd>
                  <dt className="text-ink-2">پس از ثبت</dt>
                  <dd className="text-end font-semibold" data-testid="balance-after">
                    <Balance rial={balanceAfter(kind, detail.balance, total)} />
                  </dd>
                </dl>
              )}
              <Button size="xl" className="w-full" loading={save.isPending} kbd="Ctrl+Enter" onClick={submit}>
                ثبت {WORD[kind]}
              </Button>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}

/** Who was picked, what they owe or are owed, and one tap to settle it. */
function PartyStrip({
  party,
  kind,
  settle,
  onSettle,
}: {
  party: Party;
  kind: Kind;
  settle: number;
  onSettle: () => void;
}) {
  const roles = partyRoles(party);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2 p-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-base font-bold text-primary-soft-ink">
        {party.name.slice(0, 1)}
      </span>
      <div className="min-w-0 grow">
        <p className="truncate font-semibold">{party.name}</p>
        <p className="text-xs text-ink-3">
          {roles || 'شخص'}
          {party.mobile ? ` · ${fa(party.mobile)}` : ''}
          {party.creditLimit ? (
            <>
              {' · سقف اعتبار '}
              <Amount rial={party.creditLimit} />
            </>
          ) : null}
        </p>
      </div>
      <div className="text-end text-sm">
        <p className="text-xs text-ink-3">مانده حساب</p>
        <Balance rial={party.balance} />
      </div>
      {settle > 0 && (
        <Button variant="soft" size="sm" onClick={onSettle}>
          {kind === 'receipt' ? 'دریافت کل بدهی' : 'پرداخت کل طلب'} · <Amount rial={settle} />
        </Button>
      )}
    </div>
  );
}

function RowEditor({
  row: r,
  n,
  kind,
  methods,
  errors,
  inHand,
  removable,
  onMethod,
  onPatch,
  onRemove,
}: {
  row: Row;
  n: number;
  kind: Kind;
  methods: Method[];
  errors: Record<string, string>;
  inHand: Cheque[];
  removable: boolean;
  onMethod: (m: Method) => void;
  onPatch: (p: Partial<Row>) => void;
  onRemove: () => void;
}) {
  const e = (k: string) => errors[`items.${n}.${k}`];
  const Icon = METHOD_ICON[r.method];
  return (
    <li className="rounded-xl border border-line p-3 sm:p-4" data-testid="treasury-row">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary-soft-ink">
          <Icon className="size-4.5" />
        </span>
        {methods.length > 1 ? (
          <Segmented
            label={`روش ردیف ${fa(n + 1)}`}
            size="sm"
            value={r.method}
            onChange={onMethod}
            options={methods.map((m) => ({
              value: m,
              label: METHOD_SHORT[m],
              ariaLabel: METHOD_LABEL[kind][m],
            }))}
          />
        ) : (
          <span className="font-semibold">{METHOD_LABEL[kind][r.method]}</span>
        )}
        <span className="grow" />
        {removable && (
          <IconButton label={`حذف ردیف ${fa(n + 1)}`} onClick={onRemove}>
            <Trash2 className="size-4" />
          </IconButton>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {r.method === 'cash' && (
          <Field label="صندوق" error={e('cashBoxId')} className="xl:col-span-2">
            {(id) => (
              <FundSelect
                id={id}
                kind="cash"
                value={r.cashBoxId}
                onChange={(v) => onPatch({ cashBoxId: v })}
              />
            )}
          </Field>
        )}
        {r.method === 'bank' && (
          <>
            <Field label={kind === 'receipt' ? 'به حساب بانکی' : 'از حساب بانکی'} error={e('bankAccountId')}>
              {(id) => (
                <FundSelect
                  id={id}
                  kind="bank"
                  value={r.bankAccountId}
                  onChange={(v) => onPatch({ bankAccountId: v })}
                />
              )}
            </Field>
            <Field label="شماره پیگیری" hint="اختیاری" error={e('reference')}>
              {(id) => (
                <TextInput
                  id={id}
                  dir="ltr"
                  inputMode="numeric"
                  value={r.reference}
                  onChange={(ev) => onPatch({ reference: ev.target.value })}
                />
              )}
            </Field>
          </>
        )}
        {r.method === 'cheque' && <ChequeFields row={r} kind={kind} e={e} onPatch={onPatch} />}
        {r.method === 'endorse' && (
          <Field label="چک نزد صندوق" error={e('chequeId')} className="sm:col-span-2 xl:col-span-3">
            {(id) => (
              <Select
                id={id}
                value={r.chequeId ?? ''}
                invalid={!!e('chequeId')}
                onChange={(ev) => onPatch({ chequeId: ev.target.value ? Number(ev.target.value) : null })}
              >
                <option value="">{inHand.length ? 'انتخاب چک' : 'چکی نزد صندوق نیست'}</option>
                {inHand.map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${fa(Math.round(c.amount / 10).toLocaleString('en-US'))} تومان — ${c.bankName} ${fa(c.serialNo)} — ${c.partyName} — سررسید ${new Intl.DateTimeFormat('fa-IR').format(new Date(c.dueDate))}`}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {r.method === 'endorse' ? (
          <div className="flex flex-col justify-end">
            <p className="text-xs text-ink-3">مبلغ چک</p>
            <p className="h-10 content-center text-lg font-bold">
              <Amount rial={rowAmount(r, inHand)} label />
            </p>
          </div>
        ) : (
          <Field
            label="مبلغ"
            required
            error={e('amount') ?? e('cheque.amount')}
            className={r.method === 'cheque' ? '' : 'xl:col-span-2'}
          >
            {(id) => (
              <MoneyInput
                id={id}
                className="input-lg"
                value={r.amount}
                invalid={!!(e('amount') ?? e('cheque.amount'))}
                onChange={(v) => onPatch({ amount: v })}
                words
              />
            )}
          </Field>
        )}
      </div>
    </li>
  );
}

function ChequeFields({
  row: r,
  kind,
  e,
  onPatch,
}: {
  row: Extract<Row, { method: 'cheque' }>;
  kind: Kind;
  e: (k: string) => string | undefined;
  onPatch: (p: Partial<Row>) => void;
}) {
  const sayadError = e('cheque.sayadId');
  const listId = `banks-${r.key}`;
  return (
    <>
      <Field
        label="شناسه صیادی"
        hint={r.sayadId ? `${fa(r.sayadId.length)} رقم از ۱۶` : '۱۶ رقم پایین برگه چک'}
        error={sayadError}
        className="sm:col-span-2"
      >
        {(id) => (
          <TextInput
            id={id}
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            className="num tracking-wider"
            maxLength={19}
            invalid={!!sayadError}
            value={sayadGroups(r.sayadId)}
            onChange={(ev) =>
              onPatch({ sayadId: toEnDigits(ev.target.value).replace(/\D/g, '').slice(0, 16) })
            }
          />
        )}
      </Field>
      <Field label="سریال چک" required error={e('cheque.serialNo')}>
        {(id) => (
          <TextInput
            id={id}
            dir="ltr"
            inputMode="numeric"
            invalid={!!e('cheque.serialNo')}
            value={r.serialNo}
            onChange={(ev) => onPatch({ serialNo: ev.target.value })}
          />
        )}
      </Field>
      <Field label="سررسید" required error={e('cheque.dueDate')}>
        {(id) => (
          <DateInput
            id={id}
            value={r.dueDate}
            invalid={!!e('cheque.dueDate')}
            onChange={(v) => onPatch({ dueDate: v })}
          />
        )}
      </Field>
      {kind === 'payment' ? (
        <Field label="از حساب بانکی (دسته‌چک)" required error={e('bankAccountId') ?? e('cheque.bankName')}>
          {(id) => (
            <FundSelect
              id={id}
              kind="bank"
              value={r.bankAccountId}
              onChange={(v) => onPatch({ bankAccountId: v })}
            />
          )}
        </Field>
      ) : (
        <>
          <Field label="بانک" required error={e('cheque.bankName')}>
            {(id) => (
              <>
                <TextInput
                  id={id}
                  list={listId}
                  invalid={!!e('cheque.bankName')}
                  value={r.bankName}
                  onChange={(ev) => onPatch({ bankName: ev.target.value })}
                />
                <datalist id={listId}>
                  {BANK_NAMES.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="صاحب حساب چک" hint="اگر چک مال شخص دیگری است">
            {(id) => (
              <TextInput id={id} value={r.drawer} onChange={(ev) => onPatch({ drawer: ev.target.value })} />
            )}
          </Field>
        </>
      )}
    </>
  );
}
