// The customer club at the register (inside «مشتری این فروش», F4): the chosen customer's card, or
// joining them; a new member by mobile and name in a few seconds, chosen for this sale at once.
import { Star, UserPlus } from 'lucide-react';
import { useState } from 'react';
import type { ClubCard } from '#contracts/loyalty.ts';
import { Alert, Button, Field, fa, TextInput, useFeedback } from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { useApi } from '../lib/hooks.ts';

type Customer = { id: number; name: string };

export function ClubPanel({
  customer,
  onPick,
}: {
  customer: Customer | null;
  onPick: (c: Customer) => void;
}) {
  const { toast } = useFeedback();
  const card = useApi<ClubCard | null>(customer ? `/club/card/${customer.id}` : null);
  const [adding, setAdding] = useState(false);
  const [mobile, setMobile] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const c = await api.post<ClubCard>('/club/join', { birthday: null, ...body });
      toast(`${c.name} عضو باشگاه شد${c.points ? `؛ ${fa(c.points)} امتیاز هدیه` : ''}`);
      await card.refetch();
      onPick({ id: c.partyId, name: c.name });
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  if (customer && card.data)
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-warn-ink">
        <Star className="size-5 shrink-0" aria-hidden />
        <p className="text-sm">
          <span className="font-medium">عضو باشگاه · سطح {card.data.tier}</span>
          <span className="block text-xs opacity-85">{fa(card.data.points)} امتیاز</span>
        </p>
      </div>
    );

  if (customer && card.isSuccess)
    return (
      <div className="flex flex-col gap-2">
        <Button
          variant="soft"
          icon={<UserPlus />}
          loading={busy}
          className="self-start"
          onClick={() => void join({ partyId: customer.id })}
        >
          عضویت {customer.name} در باشگاه مشتریان
        </Button>
        {error && <Alert tone="bad">{error}</Alert>}
      </div>
    );

  if (customer) return null;

  return adding ? (
    <form
      className="flex flex-col gap-3 rounded-2xl bg-surface-2 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void join({ mobile, name });
      }}
    >
      <p className="text-sm font-medium">عضو تازه باشگاه</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="موبایل">
          {(id) => (
            <TextInput
              id={id}
              dir="ltr"
              inputMode="tel"
              autoComplete="off"
              autoFocus
              maxLength={20}
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
            />
          )}
        </Field>
        <Field label="نام و نام خانوادگی">
          {(id) => (
            <TextInput id={id} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
      </div>
      {error && <Alert tone="bad">{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" loading={busy} icon={<UserPlus />}>
          عضویت و انتخاب برای این فروش
        </Button>
        <Button variant="ghost" onClick={() => setAdding(false)}>
          انصراف
        </Button>
      </div>
    </form>
  ) : (
    <Button variant="soft" icon={<UserPlus />} className="self-start" onClick={() => setAdding(true)}>
      عضو تازه باشگاه مشتریان
    </Button>
  );
}
