// فاکتور آنلاین: a sale handed to its buyer as a link on the marketplace, by SMS or a QR code to
// scan from the screen. The link stays the same however often it is shared.

import { Copy, MessageSquareText, Send } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { OnlineStatus, SharedReceipt } from '#contracts/online.ts';
import { Alert, Button, Dialog, Field, JDateTime, QrCode, TextInput, useFeedback } from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { useAction, useApi, useSettings } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

export function ShareReceiptButton({ saleId, label = 'فاکتور آنلاین' }: { saleId: number; label?: string }) {
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  if (settings?.features.online === false) return null;
  return (
    <>
      <Button variant="secondary" icon={<Send className="size-4" />} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && <ShareDialog saleId={saleId} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ saleId, onClose }: { saleId: number; onClose: () => void }) {
  const { can } = useSession();
  const { toast } = useFeedback();
  const status = useApi<OnlineStatus>(can('online.orders') ? '/online/status' : null).data;
  const existing = useApi<SharedReceipt | null>(`/sales/${saleId}/share`).data;
  const [mobile, setMobile] = useState('');
  const [result, setResult] = useState<SharedReceipt | null>(null);
  const share = useAction(
    (to: string | null) => api.post<SharedReceipt>(`/sales/${saleId}/share`, to ? { mobile: to } : {}),
    {
      onSuccess: (r, to) => {
        setResult(r);
        if (to && !r.smsError) toast('لینک فاکتور با پیامک فرستاده شد');
      },
    },
  );
  const shown = result ?? existing ?? null;
  const notConnected = status && !status.connected;
  const copy = async () => {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.url);
      toast('لینک کپی شد');
    } catch {
      toast('کپی نشد؛ لینک را خودتان انتخاب کنید', 'warn');
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      busy={share.isPending}
      title="فاکتور آنلاین"
      description="خریدار فاکتور را با لینک در گوشی می‌بیند، چاپ می‌کند یا نگه می‌دارد."
    >
      {notConnected ? (
        <Alert
          tone="info"
          action={
            can('online.manage') ? (
              <Link to="/online/settings" className="font-semibold underline">
                اتصال به بازار
              </Link>
            ) : undefined
          }
        >
          برای فرستادن فاکتور با لینک، فروشگاه باید به بازار اینترنتی وصل باشد.
        </Alert>
      ) : (
        <div className="flex flex-col gap-4">
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              share.mutate(mobile.trim() || null);
            }}
          >
            <Field label="موبایل خریدار" className="grow" hint="خالی بگذارید تا فقط لینک ساخته شود.">
              {(id) => (
                <TextInput
                  id={id}
                  dir="ltr"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="09xxxxxxxxx"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  data-autofocus
                />
              )}
            </Field>
            <Button type="submit" loading={share.isPending} icon={<MessageSquareText className="size-4" />}>
              {mobile.trim() ? 'فرستادن پیامک' : 'ساختن لینک'}
            </Button>
          </form>
          {shown?.smsError && <Alert tone="warn">{shown.smsError}</Alert>}
          {shown && (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-line p-4">
              <QrCode value={shown.url} size={180} label="لینک فاکتور برای اسکن با گوشی خریدار" />
              <div className="flex w-full items-center gap-2">
                <bdi dir="ltr" className="grow truncate rounded-lg bg-surface-2 px-2 py-1.5 text-sm">
                  {shown.url}
                </bdi>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy className="size-4" />}
                  onClick={() => void copy()}
                >
                  کپی
                </Button>
              </div>
              {shown.sentTo && (
                <p className="text-sm text-ink-3">
                  آخرین پیامک به <bdi dir="ltr">{shown.sentTo}</bdi>، <JDateTime at={shown.sentAt} />
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
