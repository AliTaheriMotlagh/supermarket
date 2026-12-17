// Scanning with the phone's camera, on phones and tablets only (they have no barcode scanner; a
// computer, even a touch register, has a USB scanner and never shows the camera: lib/device.ts).
// A full-screen view with a scan frame; each code beeps, buzzes and goes to `onCode`. In continuous
// mode (the register, a visitor's order) the view stays open for the next item and shows what each
// code did; otherwise it closes on the first code. Where the live camera is not allowed (a plain-HTTP
// store address) or refused, the phone takes a photo of the barcode instead.
import { Camera, Check, Flashlight, Image as ImageIcon, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, cx, IconButton, Spinner } from '#ui/index.ts';
import {
  decodeImage,
  frameReader,
  hasTorch,
  liveCameraPossible,
  openCamera,
  scanFeedback,
  secureAddress,
  setTorch,
} from '../lib/camera.ts';
import { onMobile } from '../lib/device.ts';

/** What a code did: a line to show (true = found), or a problem. */
export type ScanOutcome = { ok: boolean; text: string };
type OnCode = (code: string) => ScanOutcome | undefined | Promise<ScanOutcome | undefined>;

/** A camera button that appears only on phones and tablets; computers use their USB scanner. */
export function CameraScanButton({
  onCode,
  continuous = false,
  silent = false,
  label = 'اسکن با دوربین',
  className,
}: {
  onCode: OnCode;
  continuous?: boolean;
  /** The page beeps itself (the register): the camera only buzzes. */
  silent?: boolean;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!onMobile()) return null;
  return (
    <>
      <IconButton label={label} className={className} onClick={() => setOpen(true)}>
        <Camera className="size-5" />
      </IconButton>
      {open && (
        <CameraScanner
          continuous={continuous}
          silent={silent}
          onCode={onCode}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

type Mode = 'starting' | 'live' | 'photo' | 'denied';

export function CameraScanner({
  onCode,
  onClose,
  continuous = false,
  silent = false,
}: {
  onCode: OnCode;
  onClose: () => void;
  continuous?: boolean;
  silent?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [mode, setMode] = useState<Mode>('starting');
  const [torch, setTorchState] = useState<boolean | null>(null);
  const [outcome, setOutcome] = useState<(ScanOutcome & { at: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [secure, setSecure] = useState<string | null>(null);
  const handler = useRef({ onCode, onClose, continuous, silent });
  handler.current = { onCode, onClose, continuous, silent };

  const deliver = async (code: string) => {
    scanFeedback(!handler.current.silent);
    const result = (await handler.current.onCode(code)) ?? { ok: true, text: code };
    setOutcome({ ...result, at: Date.now() });
    if (!handler.current.continuous && result.ok) handler.current.onClose();
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: opens the camera once per showing; callbacks are read through refs
  useEffect(() => {
    dialog.current?.showModal();
    let stop = false;
    void (async () => {
      if (!liveCameraPossible()) {
        setMode('photo');
        setSecure(await secureAddress());
        return;
      }
      let media: MediaStream;
      try {
        media = await openCamera();
      } catch (e) {
        setMode((e as Error).name === 'NotAllowedError' ? 'denied' : 'photo');
        return;
      }
      if (stop) {
        for (const t of media.getTracks()) t.stop();
        return;
      }
      stream.current = media;
      const v = video.current!;
      v.srcObject = media;
      await v.play().catch(() => {});
      setTorchState(hasTorch(media) ? false : null);
      setMode('live');
      const read = await frameReader().catch(() => null);
      if (!read) return setMode('photo');
      let last = '';
      let lastAt = 0;
      let failed = false;
      while (!stop) {
        const code = await read(v).catch((e) => {
          if (!failed) console.warn('camera: frame not read', e);
          failed = true;
          return null;
        });
        // The same code held in view counts once; shown again after a moment, it is another item.
        if (code && !(code === last && Date.now() - lastAt < 1800)) {
          last = code;
          lastAt = Date.now();
          await deliver(code);
          if (!handler.current.continuous) return;
        } else if (code) lastAt = Date.now();
        await new Promise((r) => setTimeout(r, 120));
      }
    })();
    return () => {
      stop = true;
      for (const t of stream.current?.getTracks() ?? []) t.stop();
    };
  }, []);

  const fromPhoto = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const code = await decodeImage(file);
      if (code) await deliver(code);
      else
        setOutcome({
          ok: false,
          text: 'بارکدی در عکس پیدا نشد؛ نزدیک‌تر و با نور بیشتر، فقط از بارکد عکس بگیرید',
          at: Date.now(),
        });
    } catch {
      setOutcome({ ok: false, text: 'خواندن عکس ممکن نشد؛ دوباره امتحان کنید', at: Date.now() });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-label="اسکن بارکد با دوربین"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-black p-0 text-white backdrop:bg-black"
    >
      <video
        ref={video}
        playsInline
        muted
        className={cx('absolute inset-0 size-full object-cover', mode !== 'live' && 'invisible')}
      />

      {mode === 'live' && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="relative aspect-[16/10] w-[82vw] max-w-md rounded-2xl shadow-[0_0_0_200vmax_rgb(0_0_0/0.55)] ring-2 ring-white/85">
            <div className="animate-scan-sweep absolute inset-x-4 h-0.5 rounded-full bg-[#ff5a5f] shadow-[0_0_12px_#ff5a5f]" />
          </div>
        </div>
      )}

      {mode === 'starting' && (
        <div className="absolute inset-0 grid place-items-center">
          <Spinner className="size-8" />
        </div>
      )}

      {(mode === 'photo' || mode === 'denied') && (
        <div className="absolute inset-0 grid place-items-center p-5">
          <div className="animate-rise-in w-full max-w-sm rounded-2xl bg-surface p-6 text-center text-ink shadow-pop">
            <span className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-primary-soft text-primary-soft-ink">
              <Camera className="size-7" />
            </span>
            <h2 className="text-lg font-bold">از بارکد عکس بگیرید</h2>
            <p className="mt-1 text-sm text-ink-2">
              {mode === 'denied'
                ? 'اجازه دوربین داده نشده است. از تنظیمات مرورگر اجازه دهید، یا از بارکد عکس بگیرید.'
                : 'در این نشانی، مرورگر دوربین زنده را نمی‌دهد. عکس بارکد هم همان کار را می‌کند.'}
            </p>
            <label className="mt-5 block">
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                aria-label="عکس گرفتن از بارکد"
                onChange={(e) => {
                  void fromPhoto(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <span className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary font-medium text-primary-ink">
                {busy ? <Spinner className="size-4" /> : <ImageIcon className="size-5" />}
                عکس گرفتن از بارکد
              </span>
            </label>
            {secure && (
              <a
                href={secure}
                className="mt-3 flex items-center justify-center gap-1.5 text-sm text-primary hover:underline"
              >
                <ShieldCheck className="size-4" />
                اسکن زنده در نشانی امن
              </a>
            )}
            {secure && (
              <p className="mt-1 text-xs text-ink-3">
                مرورگر بار اول هشدار می‌دهد؛ «پیشرفته ← ادامه» را بزنید. نشانی امن مال همین فروشگاه است.
              </p>
            )}
          </div>
        </div>
      )}

      <header className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <IconButton label="بستن" className="text-white hover:bg-white/15 hover:text-white" onClick={onClose}>
          <X className="size-6" />
        </IconButton>
        <span className="font-medium">اسکن بارکد</span>
        {torch !== null ? (
          <IconButton
            label={torch ? 'خاموش کردن چراغ' : 'روشن کردن چراغ'}
            aria-pressed={torch}
            className={cx('text-white hover:bg-white/15 hover:text-white', torch && 'bg-white/25')}
            onClick={async () => {
              if (stream.current && (await setTorch(stream.current, !torch))) setTorchState(!torch);
            }}
          >
            <Flashlight className="size-5" />
          </IconButton>
        ) : (
          <span className="size-11" />
        )}
      </header>

      <footer className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black/75 to-transparent p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {outcome ? (
          <output
            key={outcome.at}
            className={cx(
              'animate-pop-in flex max-w-full items-center gap-2 rounded-full px-4 py-2 text-sm font-medium',
              outcome.ok ? 'bg-good-soft text-good-ink' : 'bg-bad-soft text-bad-ink',
            )}
          >
            {outcome.ok && <Check className="size-4 shrink-0" />}
            <span className="truncate">{outcome.text}</span>
          </output>
        ) : (
          mode === 'live' && <p className="text-sm text-white/85">بارکد را داخل کادر بگیرید</p>
        )}
        {continuous && (
          <Button size="lg" variant="secondary" className="w-full max-w-sm" onClick={onClose}>
            تمام
          </Button>
        )}
      </footer>
    </dialog>
  );
}
