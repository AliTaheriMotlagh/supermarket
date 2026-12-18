// Desktop app: checks for a newer version when asked (never by itself), and installs it with a
// progress bar. The app restarts on the new version; the store's data is untouched.
import { CircleCheck, Download, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Dialog, fa, Spinner } from '#ui/index.ts';
import { desktop } from '../lib/desktop.ts';
import { updateError } from '../lib/update-error.ts';

type Info = {
  currentVersion: string;
  version: string | null;
  notes: string | null;
  server: boolean;
  /** Why this copy cannot replace itself (older apps leave it out). */
  blocked?: string | null;
};
type Progress = { phase: string; downloaded: number; total: number; error: string | null };
type State =
  | { step: 'checking' }
  | { step: 'latest'; info: Info }
  | { step: 'available'; info: Info }
  | { step: 'installing'; progress: Progress | null }
  | { step: 'failed'; message: string };

/** Where to download the app by hand (also for desktop apps too old to update themselves). */
export const DOWNLOAD_SITE = 'https://alitaherimotlagh.github.io/supermarket/';

const mb = (bytes: number) => fa((bytes / 1_048_576).toFixed(1));

export function UpdateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, setState] = useState<State>({ step: 'checking' });

  const check = async () => {
    setState({ step: 'checking' });
    try {
      const info = await desktop<Info>('update_check');
      setState(info.version ? { step: 'available', info } : { step: 'latest', info });
    } catch (e) {
      setState({ step: 'failed', message: updateError(e) });
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: checks once each time the dialog opens
  useEffect(() => {
    if (open) void check();
  }, [open]);

  const install = async () => {
    setState({ step: 'installing', progress: null });
    const timer = setInterval(async () => {
      const progress = await desktop<Progress>('update_progress').catch(() => null);
      if (progress) setState((s) => (s.step === 'installing' ? { step: 'installing', progress } : s));
    }, 400);
    try {
      // Resolves only on failure: on success the app restarts on the new version.
      await desktop('update_install');
    } catch (e) {
      setState({ step: 'failed', message: updateError(e) });
    } finally {
      clearInterval(timer);
    }
  };

  const busy = state.step === 'installing';
  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onClose}
      size="sm"
      title="به‌روزرسانی برنامه"
      footer={
        state.step === 'available' ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              بعداً
            </Button>
            <Button
              icon={<Download className="size-4.5" />}
              onClick={install}
              disabled={!!state.info.blocked}
            >
              دریافت و نصب
            </Button>
          </>
        ) : state.step === 'failed' ? (
          <>
            <a
              href={DOWNLOAD_SITE}
              target="_blank"
              rel="noreferrer"
              className="text-sm text-primary hover:underline"
            >
              سایت برنامه
            </a>
            <Button variant="secondary" onClick={check}>
              تلاش دوباره
            </Button>
          </>
        ) : state.step === 'latest' ? (
          <Button onClick={onClose}>بستن</Button>
        ) : null
      }
    >
      {state.step === 'checking' && (
        <div className="flex items-center gap-3 py-4 text-ink-2">
          <Spinner /> در حال بررسی نسخه تازه…
        </div>
      )}
      {state.step === 'latest' && (
        <div className="flex items-center gap-3 py-2">
          <CircleCheck className="size-6 shrink-0 text-good" />
          <p>
            نسخه <span className="num">{fa(state.info.currentVersion)}</span> تازه‌ترین نسخه است.
          </p>
        </div>
      )}
      {state.step === 'available' && (
        <div className="flex flex-col gap-3 text-sm leading-7">
          <p className="text-base font-medium">
            نسخه <span className="num">{fa(state.info.version!)}</span> آماده است (نسخه فعلی:{' '}
            <span className="num">{fa(state.info.currentVersion)}</span>).
          </p>
          {state.info.notes && (
            <div className="max-h-56 overflow-y-auto rounded-lg bg-surface-2 p-3 whitespace-pre-line text-ink-2">
              {state.info.notes.replace(/\*\*/g, '')}
            </div>
          )}
          {state.info.blocked && (
            <p role="alert" className="rounded-lg bg-bad-soft p-3 text-bad-ink">
              {state.info.blocked}
            </p>
          )}
          {state.info.server && (
            <p className="rounded-lg bg-warn-soft p-3 text-warn-ink">
              این رایانه سرور فروشگاه است: هنگام نصب (حدود یک دقیقه) صندوق‌ها به سرور دسترسی ندارند. بهتر است
              در زمان خلوت نصب شود.
            </p>
          )}
          <p className="text-ink-3">داده‌های فروشگاه دست نمی‌خورد. تا پایان دریافت، کار ادامه دارد.</p>
        </div>
      )}
      {state.step === 'installing' && (
        <div className="flex flex-col gap-3 py-2">
          <p className="font-medium">
            {state.progress?.phase === 'installing'
              ? 'در حال نصب؛ برنامه خودش دوباره باز می‌شود…'
              : 'در حال دریافت نسخه تازه…'}
          </p>
          <progress
            className="h-2 w-full accent-[var(--primary)]"
            aria-label="پیشرفت دریافت"
            max={state.progress?.total || undefined}
            value={state.progress?.total ? state.progress.downloaded : undefined}
          />
          {state.progress && state.progress.downloaded > 0 && (
            <p className="num text-sm text-ink-3">
              {mb(state.progress.downloaded)}
              {state.progress.total ? ` از ${mb(state.progress.total)}` : ''} مگابایت
            </p>
          )}
        </div>
      )}
      {state.step === 'failed' && (
        <div className="flex items-start gap-3 py-2">
          <TriangleAlert className="mt-1 size-5 shrink-0 text-bad" />
          <p className="text-sm leading-7 whitespace-pre-line">{state.message}</p>
        </div>
      )}
    </Dialog>
  );
}
