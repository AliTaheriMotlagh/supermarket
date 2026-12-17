// Help where the user is: «راهنما» in the top bar explains the page in view (lib/help.ts) and links
// to its section of the full guide, which the store server serves offline. The welcome tour shows a
// new store's manager around once; it can be seen again from the help.
import {
  BookOpenText,
  Camera,
  CircleHelp,
  ListChecks,
  type LucideIcon,
  PanelRight,
  ShoppingBasket,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { SETUP_STEPS, type SetupProgress } from '#contracts/settings.ts';
import { Button, cx, Dialog, fa } from '#ui/index.ts';
import { guideAnchor, helpFor } from '../lib/help.ts';
import { useApi } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';
import { TOUR_SEEN } from '../pages/welcome-state.ts';

export function HelpButton({ onTour }: { onTour: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="راهنمای این صفحه"
        title="راهنمای این صفحه"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 hover:bg-surface-2 pointer-coarse:h-11"
      >
        <CircleHelp className="size-4.5" />
        <span className="hidden md:inline">راهنما</span>
      </button>
      {open && (
        <PageHelpDialog
          onClose={() => setOpen(false)}
          onTour={() => {
            setOpen(false);
            onTour();
          }}
        />
      )}
    </>
  );
}

function PageHelpDialog({ onClose, onTour }: { onClose: () => void; onTour: () => void }) {
  const help = helpFor(useLocation().pathname);
  return (
    <Dialog
      open
      onClose={onClose}
      title={help ? help.title : 'راهنما'}
      footer={
        <>
          <Button variant="ghost" icon={<Sparkles className="size-4" />} onClick={onTour}>
            معرفی برنامه
          </Button>
          {/* The guide is a page of its own, served by the store server: works without the internet. */}
          <a
            href={help ? `/help/#${guideAnchor(help.guide)}` : '/help/'}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[0.9375rem] font-medium text-primary-ink hover:bg-primary-hover"
          >
            <BookOpenText className="size-4" />
            {help ? 'راهنمای کامل این بخش' : 'راهنمای کامل'}
          </a>
        </>
      }
    >
      {help ? (
        <ul className="flex flex-col gap-3">
          {help.points.map((p, i) => (
            <li key={p} className="animate-rise-in flex gap-3" style={{ animationDelay: `${i * 40}ms` }}>
              <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary-soft-ink">
                {fa(i + 1)}
              </span>
              <span className="leading-7">{p}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-2">راهنمای کامل برنامه، بخش به بخش، با تصویر.</p>
      )}
    </Dialog>
  );
}

const SEEN = TOUR_SEEN;

type Slide = { icon: LucideIcon; title: string; text: string };
const SLIDES: Slide[] = [
  {
    icon: ShoppingBasket,
    title: 'خوش آمدید',
    text: 'فروش، انبار، خرید، حساب‌ها و گزارش‌ها در یک برنامه؛ روی شبکه فروشگاه و بدون اینترنت.',
  },
  {
    icon: PanelRight,
    title: 'منو',
    text: 'بخش‌ها در منوی سمت راست‌اند و هر کس فقط بخش‌های نقش خودش را می‌بیند. روی گوشی، منو با دکمه ☰ باز می‌شود.',
  },
  {
    icon: ListChecks,
    title: 'شروع کار',
    text: 'در «نمای کلی امروز» فهرست «شروع کار» قدم به قدم پیش می‌برد: مشخصات فروشگاه، کالاها و اشخاص (حتی یک‌جا از اکسل)، موجودی و اولین فروش.',
  },
  {
    icon: Camera,
    title: 'بارکد',
    text: 'بارکدخوان USB را وصل کنید و اسکن کنید؛ زبان صفحه‌کلید مهم نیست. روی گوشی و تبلت، دکمه دوربین کنار کادر جستجو بارکد را می‌خواند.',
  },
  {
    icon: CircleHelp,
    title: 'راهنما همیشه همین‌جاست',
    text: 'دکمه «راهنما» بالای صفحه می‌گوید هر صفحه برای چیست و از کجا شروع کنید.',
  },
];

/** A new store (first-start steps not done) shows its manager the tour once. */
export function useFirstVisitTour(): [boolean, (open: boolean) => void] {
  const { can } = useSession();
  const [state, setState] = useState<boolean | null>(null);
  const asked = can('reports.read') && localStorage.getItem(SEEN) !== '1';
  const progress = useApi<SetupProgress>(asked ? '/system/setup' : null).data;
  const fresh = !!progress && SETUP_STEPS.some((s) => !progress[s]);
  const open = state ?? (asked && fresh);
  return [
    open,
    (next) => {
      if (!next) localStorage.setItem(SEEN, '1');
      setState(next);
    },
  ];
}

export function WelcomeTour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const slide = SLIDES[i]!;
  const last = i === SLIDES.length - 1;
  const Icon = slide.icon;
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title="معرفی برنامه"
      footer={
        <>
          {!last && (
            <Button variant="ghost" onClick={onClose}>
              رد شدن
            </Button>
          )}
          {i > 0 && (
            <Button variant="secondary" onClick={() => setI(i - 1)}>
              قبلی
            </Button>
          )}
          <Button data-autofocus onClick={() => (last ? onClose() : setI(i + 1))}>
            {last ? 'شروع کنیم' : 'بعدی'}
          </Button>
        </>
      }
    >
      <div key={i} className="animate-rise-in flex flex-col items-center py-2 text-center">
        <span className="mb-4 grid size-16 place-items-center rounded-2xl bg-primary-soft text-primary-soft-ink">
          <Icon className="size-8" />
        </span>
        <h3 className="text-lg font-bold">{slide.title}</h3>
        <p className="mt-2 leading-7 text-ink-2">{slide.text}</p>
      </div>
      <div className="mt-4 flex justify-center gap-1.5" role="tablist" aria-label="مرحله">
        {SLIDES.map((s, j) => (
          <button
            key={s.title}
            type="button"
            role="tab"
            aria-selected={j === i}
            aria-label={`مرحله ${fa(j + 1)}: ${s.title}`}
            onClick={() => setI(j)}
            className={cx(
              'h-1.5 rounded-full transition-all',
              j === i ? 'w-6 bg-primary' : 'w-1.5 bg-line-strong',
            )}
          />
        ))}
      </div>
    </Dialog>
  );
}
