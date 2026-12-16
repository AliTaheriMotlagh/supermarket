// Cheque lifecycle (چرخه چک) as a state machine. Each transition says where the cheque goes and which
// voucher it produces; nothing else may change a cheque's status.
//
// Received:  in_hand ─deposit→ deposited ─clear→ cleared        Issued:  issued ─clear→ cleared
//               │  └──────────clear──────────┘   └bounce→ bounced                 ├bounce→ bounced
//               ├bounce→ bounced  ├return→ returned                               └cancel→ cancelled
//               └(endorsed by a payment) endorsed ─bounce→ bounced
import type { Entry } from '#accounting/index.ts';
import type { ChequeAction, ChequeStatus } from '#contracts/treasury.ts';

export type ChequeState = {
  direction: 'received' | 'issued';
  status: ChequeStatus;
  amount: number;
  partyId: number;
  /** Received: deposited to. Issued: drawn on. */
  bankAccountId: number | null;
  endorsedToId: number | null;
};

const TRANSITIONS: Record<
  'received' | 'issued',
  Partial<Record<ChequeStatus, Partial<Record<ChequeAction, ChequeStatus>>>>
> = {
  received: {
    in_hand: { deposit: 'deposited', clear: 'cleared', bounce: 'bounced', return: 'returned' },
    deposited: { clear: 'cleared', bounce: 'bounced' },
    endorsed: { bounce: 'bounced' },
  },
  issued: { issued: { clear: 'cleared', bounce: 'bounced', cancel: 'cancelled' } },
};

export function allowedActions(c: Pick<ChequeState, 'direction' | 'status'>): ChequeAction[] {
  return Object.keys(TRANSITIONS[c.direction][c.status] ?? {}) as ChequeAction[];
}

export function nextStatus(
  c: Pick<ChequeState, 'direction' | 'status'>,
  action: ChequeAction,
): ChequeStatus | null {
  return TRANSITIONS[c.direction][c.status]?.[action] ?? null;
}

/** Entries for a transition; `bankAccountId` is the account named in the action (deposit / clear). */
export function transitionEntries(
  c: ChequeState,
  action: ChequeAction,
  bankAccountId: number | null,
): Entry[] {
  const party = { kind: 'party', refId: c.partyId } as const;
  const bank = (id: number | null) => ({ kind: 'bank', refId: id! }) as const;
  const a = c.amount;
  if (c.direction === 'issued') {
    if (action === 'clear')
      return [
        { account: 'notesPayable', detail: party, amount: a },
        { account: 'bank', detail: bank(c.bankAccountId), amount: -a },
      ];
    // bounce or cancel: the debt goes back to the supplier's account
    return [
      { account: 'notesPayable', detail: party, amount: a },
      { account: 'payable', detail: party, amount: -a },
    ];
  }
  const from: Entry =
    c.status === 'deposited'
      ? { account: 'chequesInCollection', detail: bank(c.bankAccountId), amount: -a }
      : c.status === 'endorsed'
        ? { account: 'payable', detail: { kind: 'party', refId: c.endorsedToId! }, amount: -a }
        : { account: 'notesReceivable', detail: party, amount: -a };
  if (action === 'deposit')
    return [{ account: 'chequesInCollection', detail: bank(bankAccountId), amount: a }, from];
  if (action === 'clear')
    return [
      {
        account: 'bank',
        detail: bank(c.status === 'deposited' ? c.bankAccountId : bankAccountId),
        amount: a,
      },
      from,
    ];
  return [{ account: 'receivable', detail: party, amount: a }, from]; // bounce / return
}
