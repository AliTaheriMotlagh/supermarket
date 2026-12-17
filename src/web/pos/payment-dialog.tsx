// «دریافت وجه»: taking the money for a receipt. Most sales are paid one way, so one key (F6 cash, F7
// card reader, F8 card-to-card, F9 credit) puts the whole amount on a method and Enter finishes; a
// split payment is one click away. Cash shows the change as it is typed; a register with a connected
// card reader sends the card amount to it and saves the sale on approval. Touch screens get a number
// pad, phones a sheet whose button stays under the thumb.
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  NotebookPen,
  Printer,
  Split,
  UserRound,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { Party } from '#contracts/parties.ts';
import type { CardPayment, Register } from '#contracts/sales.ts';
import { formatMoney } from '#iran/money.ts';
import {
  Alert,
  Amount,
  Button,
  cx,
  Dialog,
  Field,
  fa,
  Kbd,
  MoneyInput,
  NumberPad,
  type PickerOption,
  Spinner,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { PartyPicker } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { useApi } from '../lib/hooks.ts';
import { quickTenders } from './cart.ts';
import {
  fillRest,
  METHOD_KEYS,
  METHOD_LABEL,
  METHODS,
  type Method,
  methodBlocked,
  newDraft,
  type PayDraft,
  payAllBy,
  type Settlement,
  settle,
  startSplit,
} from './payment.ts';

const METHOD_ICON: Record<Method, ReactNode> = {
  cash: <Banknote />,
  card: <CreditCard />,
  transfer: <ArrowLeftRight />,
  credit: <NotebookPen />,
};

/** A sale ready to be saved: the register adds the cart and sends it. */
export type PaidSale = {
  /** One id per payment dialog: a retry after a failure can never record the sale twice. */
  clientUuid: string;
  payments: Settlement['payments'];
  tendered: number;
  change: number;
  print: boolean;
};

type Customer = { id: number; name: string };

/** Touch screens (a touch register, a tablet) get the number pad. */
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export function PaymentDialog({
  total,
  itemCount,
  customer,
  onCustomer,
  canCredit,
  shiftId,
  register,
  printDefault,
  onClose,
  onPay,
}: {
  total: number;
  itemCount: number;
  customer: Customer | null;
  /** Picking a customer here (for credit) sets the cart's customer too. */
  onCustomer: (c: Customer | null) => void;
  canCredit: boolean;
  shiftId: number;
  register: Pick<Register, 'cardReader' | 'bankAccountId'> | undefined;
  printDefault: boolean;
  onClose: () => void;
  onPay: (sale: PaidSale) => Promise<void>;
}) {
  const { confirm } = useFeedback();
  const formId = useId();
  const [draft, setDraft] = useState<PayDraft>(newDraft);
  const [print, setPrint] = useState(printDefault);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The card reader: idle → charging → approved (the sale saves itself) or an error to retry.
  const [charging, setCharging] = useState(false);
  const [approval, setApproval] = useState<CardPayment | null>(null);
  const [manualCard, setManualCard] = useState(false);
  const clientUuid = useRef(crypto.randomUUID()).current;
  const inflight = useRef(false);
  const body = useRef<HTMLDivElement>(null);

  const ctx = { canCredit, hasCustomer: !!customer, bankLinked: !!register?.bankAccountId };
  const s = settle(total, draft, ctx);
  const reader = !!register?.cardReader;
  const needsCharge = reader && s.card > 0 && !approval && !manualCard;
  const locked = !!approval; // an approved card amount is fixed
  const touch = coarse();

  const update = (next: PayDraft) => {
    setDraft(next);
    setError(null);
  };
  const choose = (m: Method) => {
    if (locked && m !== 'card') return;
    update(payAllBy(draft, m));
  };

  // After a method is chosen, its first field takes the keys (the cash handed over, the customer…).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the chosen method is the trigger
  useEffect(() => {
    const el = body.current?.querySelector<HTMLElement>('[data-method-focus]');
    el?.focus();
    if (el instanceof HTMLInputElement) el.select();
  }, [draft.method, draft.split]);

  const save = async (cardReference?: string) => {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError(null);
    const payments = cardReference
      ? s.payments.map((p) => (p.method === 'card' ? { ...p, reference: cardReference } : p))
      : s.payments;
    try {
      await onPay({ clientUuid, payments, tendered: s.tendered, change: s.change, print });
    } catch (e) {
      setError((e as Error).message);
      inflight.current = false;
      setBusy(false);
    }
  };

  /** Sends the card amount to the terminal and waits; on approval the sale is saved with its RRN. */
  const charge = async () => {
    if (inflight.current || charging) return;
    setCharging(true);
    setError(null);
    try {
      const r = await api.post<CardPayment>('/pos/card-payments', {
        clientUuid: crypto.randomUUID(),
        shiftId,
        amount: s.card,
      });
      if (r.status === 'approved') {
        setApproval(r);
        setCharging(false);
        await save(r.rrn ?? undefined);
        return;
      }
      setError(r.message ?? 'تراکنش کارتخوان ناموفق بود');
    } catch (e) {
      setError((e as Error).message);
    }
    setCharging(false);
  };

  const go = () => {
    if (s.problem || busy || charging) return;
    void (needsCharge ? charge() : save(approval?.rrn ?? undefined));
  };

  const requestClose = async () => {
    if (busy || charging) return;
    if (
      approval &&
      !(await confirm({
        title: 'پرداخت کارتی تأیید شده است',
        message:
          'پول از کارت مشتری کسر شده ولی فروش هنوز ثبت نشده است. اگر ببندید، مبلغ را از طریق کارتخوان به مشتری برگردانید.',
        confirmLabel: 'بستن بدون ثبت',
        danger: true,
      }))
    )
      return;
    onClose();
  };

  // F6–F9 put the whole amount on one method (in a split, the rest); F10 finishes, like the register.
  const keys = useRef({ choose, go, split: draft.split, canCredit });
  keys.current = { choose, go, split: draft.split, canCredit };
  useEffect(() => {
    const byKey: Record<string, Method> = { F6: 'cash', F7: 'card', F8: 'transfer', F9: 'credit' };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F10') {
        e.preventDefault();
        keys.current.go();
        return;
      }
      const m = byKey[e.key];
      if (!m || (m === 'credit' && !keys.current.canCredit)) return;
      e.preventDefault();
      if (keys.current.split && m !== 'cash')
        setDraft((d) => fillRest(total, d, m as Exclude<Method, 'cash'>));
      else keys.current.choose(m);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [total]);

  const label = needsCharge ? `ارسال ${formatMoney(s.card)} به کارتخوان` : 'ثبت فروش';
  return (
    <Dialog
      open
      onClose={() => void requestClose()}
      size="lg"
      busy={busy || charging}
      title="دریافت وجه"
      description={`${fa(itemCount)} قلم · ${customer ? customer.name : 'مشتری عمومی'}`}
      footer={
        <>
          <label className="me-auto flex cursor-pointer items-center gap-2 text-sm text-ink-2 select-none">
            <input
              type="checkbox"
              className="size-4.5 accent-[var(--primary)]"
              checked={print}
              onChange={(e) => setPrint(e.target.checked)}
            />
            <Printer className="size-4" aria-hidden />
            چاپ رسید
          </label>
          <Button
            variant="secondary"
            className="max-sm:hidden"
            disabled={busy || charging}
            onClick={requestClose}
          >
            انصراف
          </Button>
          <Button
            type="submit"
            form={formId}
            size="lg"
            className="min-w-44 max-sm:grow"
            loading={busy || charging}
            disabled={!!s.problem}
            icon={needsCharge ? <CreditCard /> : <CheckCircle2 />}
            kbd="Enter"
          >
            {label}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        className="flex flex-col gap-4"
      >
        <Summary total={total} s={s} />
        <div ref={body} className="flex flex-col gap-4">
          {draft.split ? (
            <SplitRows
              total={total}
              draft={draft}
              s={s}
              ctx={ctx}
              locked={locked}
              onChange={update}
              touch={touch}
              customer={customer}
              onCustomer={onCustomer}
            />
          ) : (
            <>
              <MethodTiles value={draft.method} ctx={ctx} locked={locked} onChoose={choose} />
              {draft.method === 'cash' && (
                <CashIn
                  cash={s.cash}
                  tendered={draft.tendered}
                  onTendered={(v) => update({ ...draft, tendered: v })}
                  touch={touch}
                />
              )}
              {draft.method === 'card' && (
                <CardIn
                  amount={s.card}
                  reader={reader}
                  manual={manualCard}
                  onManual={setManualCard}
                  charging={charging}
                  approval={approval}
                  reference={draft.cardRef}
                  onReference={(v) => update({ ...draft, cardRef: v })}
                />
              )}
              {draft.method === 'transfer' && (
                <Field label="شماره پیگیری کارت به کارت" hint="اختیاری؛ برای تطبیق با گردش حساب بانک">
                  {(id) => (
                    <TextInput
                      id={id}
                      data-method-focus
                      dir="ltr"
                      inputMode="numeric"
                      maxLength={40}
                      value={draft.transferRef}
                      onChange={(e) => update({ ...draft, transferRef: e.target.value })}
                    />
                  )}
                </Field>
              )}
              {draft.method === 'credit' && (
                <CreditIn customer={customer} amount={s.credit} onCustomer={onCustomer} />
              )}
            </>
          )}
          {!locked && (
            <button
              type="button"
              onClick={() => update(draft.split ? payAllBy(draft, draft.method) : startSplit(total, draft))}
              className="inline-flex items-center gap-1.5 self-start rounded-lg px-2 py-1 text-sm font-medium text-primary hover:bg-primary-soft"
            >
              {draft.split ? <X className="size-4" /> : <Split className="size-4" />}
              {draft.split ? 'پرداخت با یک روش' : 'پرداخت ترکیبی (چند روش)'}
            </button>
          )}
        </div>
        {(error || (s.problem && s.shortfall === 0)) && <Alert tone="bad">{error ?? s.problem}</Alert>}
      </form>
    </Dialog>
  );
}

/** The amount due and, beside it, the change (or what is still missing). */
function Summary({ total, s }: { total: number; s: Settlement }) {
  const short = s.shortfall > 0;
  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3">
      <div className="bg-hero bg-girih rounded-2xl px-4 py-3 text-white shadow-md sm:px-5 sm:py-4">
        <div className="text-xs opacity-85 sm:text-sm">مبلغ قابل پرداخت</div>
        <div
          className="mt-0.5 text-2xl leading-tight font-black tracking-tight sm:text-4xl"
          data-testid="amount-due"
        >
          <Amount rial={total} />
          <span className="ms-1 text-sm font-medium opacity-85 sm:text-base">تومان</span>
        </div>
      </div>
      <div
        aria-live="polite"
        className={cx(
          'rounded-2xl px-4 py-3 ring-1 ring-inset sm:px-5 sm:py-4',
          short
            ? 'bg-bad-soft text-bad-ink ring-bad/25'
            : s.change > 0
              ? 'bg-good-soft text-good-ink ring-good/25'
              : 'bg-surface-2 text-ink ring-line',
        )}
      >
        <div className="text-xs opacity-85 sm:text-sm">{short ? 'کسری پول نقد' : 'باقی پول مشتری'}</div>
        <div
          className="mt-0.5 text-2xl leading-tight font-black tracking-tight sm:text-4xl"
          data-testid="change"
        >
          <Amount rial={short ? s.shortfall : s.change} />
          <span className="ms-1 text-sm font-medium opacity-85 sm:text-base">تومان</span>
        </div>
      </div>
    </div>
  );
}

function MethodTiles({
  value,
  ctx,
  locked,
  onChoose,
}: {
  value: Method;
  ctx: Parameters<typeof methodBlocked>[1];
  locked: boolean;
  onChoose: (m: Method) => void;
}) {
  const shown = METHODS.filter((m) => m !== 'credit' || ctx.canCredit);
  return (
    <div
      role="radiogroup"
      aria-label="روش پرداخت"
      className={cx('grid gap-2', shown.length === 4 ? 'grid-cols-4' : 'grid-cols-3')}
    >
      {shown.map((m) => {
        const on = m === value;
        const blocked = methodBlocked(m, ctx);
        return (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio, one per payment method
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!!blocked || (locked && m !== 'card')}
            title={blocked ?? undefined}
            onClick={() => onChoose(m)}
            className={cx(
              'relative flex flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2.5 text-sm font-semibold transition-all select-none disabled:cursor-not-allowed disabled:opacity-40 sm:py-3 [&>svg]:size-6',
              on
                ? 'border-primary bg-primary-soft text-primary-soft-ink shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_14%,transparent)]'
                : 'border-line-strong bg-surface text-ink-2 hover:border-ink-3/50 hover:text-ink',
            )}
          >
            {METHOD_ICON[m]}
            <span className="max-sm:text-xs">{METHOD_LABEL[m]}</span>
            <Kbd className="absolute top-1.5 left-1.5">{METHOD_KEYS[m]}</Kbd>
          </button>
        );
      })}
    </div>
  );
}

function CashIn({
  cash,
  tendered,
  onTendered,
  touch,
}: {
  cash: number;
  tendered: number | null;
  onTendered: (rial: number | null) => void;
  touch: boolean;
}) {
  if (cash <= 0) return null;
  const shown = tendered ?? cash;
  return (
    <div className={cx('grid gap-3', touch && 'sm:grid-cols-[1fr_15rem]')}>
      <div className="flex flex-col gap-3">
        <Field label="مبلغ دریافتی از مشتری" hint="خالی یعنی همان مبلغ فاکتور">
          {(id) => (
            <MoneyInput
              id={id}
              data-autofocus
              data-method-focus
              className="input-lg"
              value={tendered}
              placeholder={formatMoney(cash, { label: false })}
              onChange={onTendered}
            />
          )}
        </Field>
        <div className="flex flex-wrap gap-2">
          {quickTenders(cash).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={shown === v}
              onClick={() => onTendered(v === cash ? null : v)}
              className={cx(
                'num rounded-lg border px-3 py-2 text-sm font-semibold transition-colors pointer-coarse:px-4 pointer-coarse:py-2.5',
                shown === v
                  ? 'border-primary bg-primary-soft text-primary-soft-ink'
                  : 'border-line-strong bg-surface hover:border-primary',
              )}
            >
              <Amount rial={v} />
              {v === cash && <span className="ms-1 text-xs font-normal opacity-75">(دقیق)</span>}
            </button>
          ))}
        </div>
      </div>
      {touch && <NumberPad value={tendered} onChange={onTendered} />}
    </div>
  );
}

function CardIn({
  amount,
  reader,
  manual,
  onManual,
  charging,
  approval,
  reference,
  onReference,
}: {
  amount: number;
  reader: boolean;
  manual: boolean;
  onManual: (v: boolean) => void;
  charging: boolean;
  approval: CardPayment | null;
  reference: string;
  onReference: (v: string) => void;
}) {
  if (approval)
    return (
      <Alert tone="good" title="پرداخت کارتی تأیید شد">
        شماره مرجع{' '}
        <bdi className="num" dir="ltr">
          {approval.rrn}
        </bdi>
        {approval.maskedPan && (
          <bdi className="num ms-2" dir="ltr">
            {approval.maskedPan}
          </bdi>
        )}
      </Alert>
    );
  if (charging)
    return (
      <div className="flex items-center gap-3 rounded-xl bg-info-soft px-4 py-4 text-info-ink">
        <Spinner className="size-6" />
        <div>
          <p className="font-bold">مبلغ {formatMoney(amount)} به کارتخوان فرستاده شد</p>
          <p className="text-sm">منتظر کشیدن کارت و وارد کردن رمز توسط مشتری…</p>
        </div>
      </div>
    );
  const refField = (
    <Field label="شماره پیگیری رسید کارتخوان" hint="اختیاری؛ برای تطبیق با صورت‌حساب بانک">
      {(id) => (
        <TextInput
          id={id}
          data-method-focus
          dir="ltr"
          inputMode="numeric"
          maxLength={40}
          value={reference}
          onChange={(e) => onReference(e.target.value)}
        />
      )}
    </Field>
  );
  if (!reader) return refField;
  return manual ? (
    <div className="flex flex-col gap-3">
      {refField}
      <button
        type="button"
        className="self-start text-sm font-medium text-primary hover:underline"
        onClick={() => onManual(false)}
      >
        ارسال مبلغ به کارتخوان متصل
      </button>
    </div>
  ) : (
    <Alert
      tone="info"
      action={
        <Button size="sm" variant="secondary" onClick={() => onManual(true)}>
          ثبت دستی
        </Button>
      }
    >
      با «ارسال به کارتخوان» مبلغ روی دستگاه می‌آید و پس از تأیید، فروش خودکار ثبت می‌شود. اگر کارت را جداگانه
      روی دستگاه کشیده‌اید، «ثبت دستی» را بزنید.
    </Alert>
  );
}

function CreditIn({
  customer,
  amount,
  onCustomer,
}: {
  customer: Customer | null;
  amount: number;
  onCustomer: (c: Customer | null) => void;
}) {
  const [changing, setChanging] = useState(false);
  const party = useApi<Party>(customer ? `/parties/${customer.id}` : null).data;
  const qc = useQueryClient();
  // The balance must be today's: another register may have just sold to the same customer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch when the customer changes
  useEffect(() => {
    if (customer) void qc.invalidateQueries({ queryKey: [`/parties/${customer.id}`] });
  }, [customer?.id]);
  if (!customer || changing)
    return (
      <Field label="مشتری نسیه" hint="با نام، کد یا شماره موبایل پیدا کنید">
        {(id) => (
          <PartyPicker
            id={id}
            partyRole="customer"
            autoFocus
            value={customer ? ({ id: customer.id, label: customer.name } as PickerOption) : null}
            onPick={(o) => {
              if (o) onCustomer({ id: o.id, name: o.label });
              setChanging(false);
            }}
          />
        )}
      </Field>
    );
  const limit = party?.creditLimit ?? null;
  const after = (party?.balance ?? 0) + amount;
  const over = limit !== null && after > limit;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 p-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary-soft-ink">
        <UserRound className="size-5" />
      </span>
      <div className="min-w-0 grow text-sm">
        <p className="truncate font-semibold">{customer.name}</p>
        {party ? (
          <p className="text-ink-2">
            مانده فعلی <Amount rial={Math.abs(party.balance)} label />{' '}
            {party.balance > 0 ? 'بدهکار' : party.balance < 0 ? 'بستانکار' : ''}
            {limit !== null && (
              <span className={cx('ms-2', over && 'font-semibold text-bad-ink')}>
                · سقف اعتبار <Amount rial={limit} />
              </span>
            )}
          </p>
        ) : (
          <Spinner className="size-4" />
        )}
      </div>
      <Button size="sm" variant="ghost" data-method-focus onClick={() => setChanging(true)}>
        تغییر مشتری
      </Button>
    </div>
  );
}

function SplitRows({
  total,
  draft,
  s,
  ctx,
  locked,
  onChange,
  touch,
  customer,
  onCustomer,
}: {
  total: number;
  draft: PayDraft;
  s: Settlement;
  ctx: Parameters<typeof methodBlocked>[1];
  locked: boolean;
  onChange: (d: PayDraft) => void;
  touch: boolean;
  customer: Customer | null;
  onCustomer: (c: Customer | null) => void;
}) {
  const others = (['card', 'transfer', 'credit'] as const).filter((m) => m !== 'credit' || ctx.canCredit);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line p-3">
      {others.map((m, i) => {
        const blocked = methodBlocked(m, ctx);
        return (
          <div
            key={m}
            className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2 max-sm:grid-cols-[6rem_1fr_auto]"
          >
            <span className="flex items-center gap-2 text-sm font-medium [&>svg]:size-4.5 [&>svg]:text-ink-3">
              {METHOD_ICON[m]}
              {METHOD_LABEL[m]}
            </span>
            <MoneyInput
              aria-label={`مبلغ ${METHOD_LABEL[m]}`}
              data-method-focus={i === 0 ? true : undefined}
              value={draft[m] || null}
              disabled={!!blocked || (locked && m === 'card')}
              onChange={(v) => onChange({ ...draft, [m]: v ?? 0, tendered: null })}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={!!blocked || s.cash <= 0 || (locked && m === 'card')}
              onClick={() => onChange(fillRest(total, draft, m))}
              title="باقی‌مانده مبلغ را با این روش بگیر"
            >
              باقی‌مانده <Kbd>{METHOD_KEYS[m]}</Kbd>
            </Button>
          </div>
        );
      })}
      {draft.credit > 0 && (
        <div className="mt-1">
          <CreditIn customer={customer} amount={draft.credit} onCustomer={onCustomer} />
        </div>
      )}
      <div className="mt-1 border-t border-line pt-3">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="flex items-center gap-2 font-medium [&>svg]:size-4.5 [&>svg]:text-ink-3">
            {METHOD_ICON.cash}
            سهم نقد
          </span>
          <Amount rial={Math.max(s.cash, 0)} label className="font-bold" />
        </div>
        <CashIn
          cash={s.cash}
          tendered={draft.tendered}
          onTendered={(v) => onChange({ ...draft, tendered: v })}
          touch={touch}
        />
      </div>
    </div>
  );
}
