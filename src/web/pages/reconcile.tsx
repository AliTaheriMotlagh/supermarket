// Bank reconciliation (مغایرت‌گیری بانکی): enter the statement's day and closing balance, tick the book
// lines the statement shows, and save once the difference is zero. What stays unticked is money in
// transit, and the reconciliation statement explains the book balance with it.

import { CheckCheck, Landmark, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { BankBookLine, BankReconciliation, BankReconciliationState } from '#contracts/treasury.ts';
import { todayIso } from '#iran/jalali.ts';
import { searchKey, toEnDigits } from '#iran/text.ts';
import {
  Alert,
  Amount,
  Button,
  Card,
  type Column,
  cx,
  DataTable,
  DateInput,
  EmptyState,
  Field,
  fa,
  JDate,
  JDateTime,
  MoneyInput,
  PageHeader,
  SearchBox,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { ExportButton } from '../components/export.tsx';
import { Toolbar } from '../components/page.tsx';
import { FundSelect } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

/** The statement's figures against the ticked lines: what is left to explain, and the book identity. */
export function reconcileFigures(
  state: Pick<BankReconciliationState, 'clearedBalance' | 'bookBalance' | 'open'>,
  ticked: ReadonlySet<number>,
  statementBalance: number | null,
) {
  let tickedSum = 0;
  let depositsInTransit = 0;
  let paymentsInTransit = 0;
  for (const l of state.open) {
    if (ticked.has(l.id)) tickedSum += l.amount;
    else if (l.amount > 0) depositsInTransit += l.amount;
    else paymentsInTransit -= l.amount;
  }
  const agreed = state.clearedBalance + tickedSum;
  return {
    tickedSum,
    agreed,
    difference: statementBalance === null ? null : statementBalance - agreed,
    depositsInTransit,
    paymentsInTransit,
  };
}

export function BankReconciliationPage() {
  const { can } = useSession();
  const { confirm } = useFeedback();
  const [params, setParams] = useSearchParams();
  const bankId = Number(params.get('bank')) || null;
  const [date, setDate] = useState<string | null>(todayIso());
  const [balance, setBalance] = useState<number | null>(null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const state = useApi<BankReconciliationState>(bankId && date ? '/bank-reconciliation' : null, {
    bankAccountId: bankId,
    date,
  });
  const history = useApi<BankReconciliation[]>(bankId ? '/bank-reconciliations' : null, {
    bankAccountId: bankId,
  });
  const s = state.data && state.data.bankAccountId === bankId ? state.data : undefined;
  const open = s?.open ?? [];
  const f = s && reconcileFigures(s, ticked, balance);
  const shown = useMemo(() => {
    const key = searchKey(q);
    const digits = toEnDigits(q).replace(/\D/g, '');
    if (!key) return open;
    return open.filter(
      (l) =>
        searchKey(l.description).includes(key) ||
        (digits && String(Math.abs(l.amount) / 10).includes(digits)) ||
        String(l.voucherNumber) === digits,
    );
  }, [open, q]);
  const pick = (id: number | null) => {
    setParams(id ? { bank: String(id) } : {}, { replace: true });
    setTicked(new Set());
    setBalance(null);
  };
  const toggle = (id: number) =>
    setTicked((t) => {
      const n = new Set(t);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const allShown = shown.length > 0 && shown.every((l) => ticked.has(l.id));
  const save = useAction(
    () =>
      api.post('/bank-reconciliations', {
        bankAccountId: bankId,
        statementDate: date,
        statementBalance: balance,
        lineIds: open.filter((l) => ticked.has(l.id)).map((l) => l.id),
        note: note || null,
      }),
    {
      success: 'مغایرت‌گیری ثبت شد',
      onSuccess: () => {
        setTicked(new Set());
        setBalance(null);
        setNote('');
      },
    },
  );
  const undo = useAction((id: number) => api.del(`/bank-reconciliations/${id}`), {
    success: 'آخرین مغایرت‌گیری برگشت خورد',
  });

  const columns: Column<BankBookLine>[] = [
    {
      key: 'c',
      header: (
        <input
          type="checkbox"
          aria-label="علامت همه ردیف‌های نمایش‌داده‌شده"
          className="size-4.5 accent-[var(--primary)] pointer-coarse:size-5"
          checked={allShown}
          onChange={() =>
            setTicked((t) => {
              const n = new Set(t);
              for (const l of shown) allShown ? n.delete(l.id) : n.add(l.id);
              return n;
            })
          }
        />
      ),
      cell: (l) => (
        <input
          type="checkbox"
          aria-label={`در صورت‌حساب آمده: ${l.description}`}
          className="size-4.5 accent-[var(--primary)] pointer-coarse:size-5"
          checked={ticked.has(l.id)}
          onClick={(e) => e.stopPropagation()}
          onChange={() => toggle(l.id)}
        />
      ),
    },
    { key: 'd', header: 'تاریخ', cell: (l) => <JDate iso={l.date} /> },
    {
      key: 'v',
      header: 'سند',
      cell: (l) => (
        <Link
          className="num text-primary"
          to={`/vouchers/${l.voucherId}`}
          onClick={(e) => e.stopPropagation()}
        >
          {fa(l.voucherNumber)}
        </Link>
      ),
    },
    { key: 's', header: 'شرح', cell: (l) => fa(l.description) },
    {
      key: 'in',
      header: 'واریز',
      align: 'end',
      cell: (l) => (l.amount > 0 ? <Amount rial={l.amount} /> : ''),
    },
    {
      key: 'out',
      header: 'برداشت',
      align: 'end',
      cell: (l) => (l.amount < 0 ? <Amount rial={-l.amount} /> : ''),
    },
  ];

  const settled = f?.difference === 0;
  return (
    <>
      <PageHeader
        title="مغایرت‌گیری بانکی"
        subtitle="ردیف‌های دفتر بانک را با صورت‌حساب بانک تطبیق دهید؛ آنچه می‌ماند، وجوه در راه است"
      />
      <div className="flex flex-col gap-4">
        <Card>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="حساب بانکی" required>
              {(id) => <FundSelect id={id} kind="bank" value={bankId} onChange={pick} />}
            </Field>
            <Field label="تاریخ صورت‌حساب" required>
              {(id) => (
                <DateInput
                  id={id}
                  value={date}
                  onChange={(d) => {
                    setDate(d);
                    setTicked(new Set());
                  }}
                />
              )}
            </Field>
            <Field label="مانده پایان صورت‌حساب" required hint="همان عددی که بانک در پایان صورت‌حساب نوشته">
              {(id) => <MoneyInput id={id} value={balance} onChange={setBalance} />}
            </Field>
          </div>
          {s?.last && (
            <p className="mt-3 text-sm text-ink-2">
              آخرین مغایرت‌گیری: صورت‌حساب <JDate iso={s.last.statementDate} /> با مانده{' '}
              <Amount rial={s.last.statementBalance} label />
            </p>
          )}
        </Card>

        {!bankId ? (
          <Card>
            <EmptyState icon={<Landmark />} title="یک حساب بانکی انتخاب کنید">
              ردیف‌های دفتر آن حساب که هنوز در صورت‌حسابی نیامده‌اند اینجا فهرست می‌شوند.
            </EmptyState>
          </Card>
        ) : (
          s &&
          f && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Figure label="مانده صورت‌حساب" rial={balance} />
                <Figure label="تطبیق‌شده تاکنون" rial={s.clearedBalance} hint="در مغایرت‌گیری‌های قبلی" />
                <Figure label="علامت‌خورده" rial={f.tickedSum} hint={`${fa(ticked.size)} ردیف`} />
                <Figure
                  label="اختلاف"
                  rial={f.difference}
                  tone={f.difference === null ? undefined : settled ? 'good' : 'bad'}
                  hint={settled ? 'صورت‌حساب با دفتر می‌خواند' : 'باید صفر شود'}
                />
              </div>
              <Card padded={false}>
                <Toolbar>
                  <SearchBox
                    className="w-full sm:w-72"
                    value={q}
                    onChange={setQ}
                    placeholder="شرح، مبلغ یا شماره سند…"
                  />
                  <span className="text-sm text-ink-2">
                    {fa(open.length)} ردیف تطبیق‌نشده تا <JDate iso={s.date} />
                  </span>
                  <span className="ms-auto">
                    <ExportButton<BankBookLine>
                      name={`ردیف‌های تطبیق‌نشده ${s.bankAccountName}`}
                      rows={open}
                      columns={[
                        { key: 'date', header: 'تاریخ', kind: 'date', value: (l) => l.date },
                        {
                          key: 'voucher',
                          header: 'سند',
                          kind: 'number',
                          sum: false,
                          value: (l) => l.voucherNumber,
                        },
                        { key: 'desc', header: 'شرح', value: (l) => l.description },
                        {
                          key: 'in',
                          header: 'واریز',
                          kind: 'money',
                          value: (l) => Math.max(l.amount, 0),
                        },
                        {
                          key: 'out',
                          header: 'برداشت',
                          kind: 'money',
                          value: (l) => Math.max(-l.amount, 0),
                        },
                      ]}
                    />
                  </span>
                </Toolbar>
                <DataTable
                  columns={columns}
                  rows={shown}
                  rowKey={(l) => l.id}
                  loading={state.isFetching}
                  onRowClick={(l) => toggle(l.id)}
                  rowClassName={(l) => (ticked.has(l.id) ? 'bg-primary-soft/50' : undefined)}
                  empty={q ? 'ردیفی با این جستجو نیست' : 'همه ردیف‌های دفتر تا این تاریخ تطبیق شده‌اند'}
                />
              </Card>
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <Card title="صورت مغایرت">
                  <dl className="text-sm">
                    <Row label="مانده صورت‌حساب بانک" rial={balance ?? 0} />
                    <Row label="به‌علاوه: واریزهای در راه" rial={f.depositsInTransit} />
                    <Row label="منهای: برداشت‌های در راه" rial={-f.paymentsInTransit} />
                    <Row
                      strong
                      label="مانده دفتر تا این تاریخ"
                      rial={(balance ?? 0) + f.depositsInTransit - f.paymentsInTransit}
                    />
                    {!settled && (
                      <p className="mt-2 text-xs leading-5 text-ink-3">
                        مانده دفتر: <Amount rial={s.bookBalance} label />. وقتی اختلاف صفر شود، این دو
                        برابرند.
                      </p>
                    )}
                  </dl>
                </Card>
                <Card title="ثبت">
                  <div className="flex flex-col gap-4">
                    {!settled && (
                      <Alert tone="info">
                        کارمزد، سود یا برداشتی که در صورت‌حساب هست و در دفتر نیست، اول در{' '}
                        <Link
                          className="text-primary underline"
                          to="/treasury/new?kind=payment&target=account"
                        >
                          دریافت و پرداخت
                        </Link>{' '}
                        ثبت شود تا اینجا بیاید.
                      </Alert>
                    )}
                    <Field label="توضیحات">
                      {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
                    </Field>
                    {can('treasury.write') && (
                      <Button
                        size="lg"
                        icon={<CheckCheck className="size-4.5" />}
                        loading={save.isPending}
                        disabled={!settled}
                        onClick={() => save.mutate(undefined)}
                      >
                        ثبت مغایرت‌گیری
                      </Button>
                    )}
                  </div>
                </Card>
              </div>
            </>
          )
        )}

        {bankId && history.data && history.data.length > 0 && (
          <Card title="مغایرت‌گیری‌های قبلی" padded={false}>
            <DataTable
              rows={history.data}
              rowKey={(r) => r.id}
              columns={[
                { key: 'd', header: 'تاریخ صورت‌حساب', cell: (r) => <JDate iso={r.statementDate} /> },
                {
                  key: 'b',
                  header: 'مانده',
                  align: 'end',
                  cell: (r) => <Amount rial={r.statementBalance} />,
                },
                { key: 'n', header: 'ردیف', align: 'end', cell: (r) => fa(r.lineCount) },
                { key: 'u', header: 'ثبت', cell: (r) => <JDateTime at={r.createdAt} /> },
                { key: 'by', header: 'کاربر', cell: (r) => r.createdByName ?? '—' },
                { key: 'note', header: 'توضیحات', cell: (r) => r.note ?? '' },
                {
                  key: 'x',
                  header: '',
                  align: 'end',
                  cell: (r) =>
                    r.id === history.data![0]!.id &&
                    can('treasury.write') && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Undo2 className="size-4" />}
                        loading={undo.isPending}
                        onClick={async () => {
                          if (
                            await confirm({
                              title: 'برگشت مغایرت‌گیری',
                              message: 'ردیف‌های این صورت‌حساب دوباره تطبیق‌نشده می‌شوند.',
                              confirmLabel: 'برگشت',
                              danger: true,
                            })
                          )
                            undo.mutate(r.id);
                        }}
                      >
                        برگشت
                      </Button>
                    ),
                },
              ]}
            />
          </Card>
        )}
      </div>
    </>
  );
}

function Figure({
  label,
  rial,
  hint,
  tone,
}: {
  label: string;
  rial: number | null;
  hint?: string;
  tone?: 'good' | 'bad';
}) {
  return (
    <div
      className={cx(
        'rounded-xl border p-3',
        tone === 'good'
          ? 'border-transparent bg-good-soft text-good-soft-ink'
          : tone === 'bad'
            ? 'border-transparent bg-bad-soft text-bad-soft-ink'
            : 'border-line bg-surface',
      )}
    >
      <div className={cx('text-xs', tone ? undefined : 'text-ink-2')}>{label}</div>
      <div className="mt-1 text-lg font-bold">
        {rial === null ? '—' : <Amount rial={rial} label className={tone ? 'text-inherit' : undefined} />}
      </div>
      {hint && <div className={cx('text-xs', tone ? undefined : 'text-ink-3')}>{hint}</div>}
    </div>
  );
}

function Row({ label, rial, strong }: { label: string; rial: number; strong?: boolean }) {
  return (
    <div className={cx('flex justify-between py-1', strong && 'mt-1 border-t border-line pt-2 font-bold')}>
      <dt className={strong ? undefined : 'text-ink-2'}>{label}</dt>
      <dd>
        <Amount rial={rial} label={strong} />
      </dd>
    </div>
  );
}
