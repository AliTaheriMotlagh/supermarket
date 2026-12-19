// Page furniture shared by the back-office screens.

import { ArrowRight, ChevronDown, CopyPlus, Printer, Save } from 'lucide-react';
import {
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, cx } from '#ui/index.ts';
import { printDocument } from '../lib/desktop.ts';

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="-ms-1 mb-0.5 inline-flex min-h-8 items-center gap-1 rounded-lg ps-1 pe-2 text-sm text-ink-2 hover:bg-surface-2 hover:text-primary pointer-coarse:min-h-10"
    >
      <ArrowRight className="size-4" />
      {children}
    </Link>
  );
}

/** Filters in one row above the list they scope. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">{children}</div>;
}

/** Opens a print view in a new tab (it prints itself and can be reprinted from there). */
export function PrintButton({ href, children = 'چاپ' }: { href: string; children?: ReactNode }) {
  return (
    <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => printDocument(href)}>
      {children}
    </Button>
  );
}

/** Inside a form's part (SectionedForm) a block's title is one level down: the part has the h2. */
const InPart = createContext(false);

/** A labelled block of a form: its title, a line on what it is for, and its fields. */
export function FormSection({
  title,
  description,
  children,
  actions,
  id,
  optional,
  error,
}: {
  title: string;
  /** One line under the title: what these settings change, where they show. */
  description?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  /** An anchor for a link to this section (an index at the top of a long form). */
  id?: string;
  /**
   * Fields most records leave alone: the block shows its title only, and opens with a click. `true`
   * starts it closed; `'open'` starts it open (the record already uses it).
   */
  optional?: boolean | 'open';
  /** A field inside failed to save: a closed block opens, so its message shows. */
  error?: boolean;
}) {
  const Heading = useContext(InPart) ? 'h3' : 'h2';
  const [open, setOpen] = useState(optional !== true || !!error);
  useEffect(() => {
    if (error) setOpen(true);
  }, [error]);
  const bodyId = useId();
  return (
    <section id={id} className="scroll-mt-24 rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className={cx('flex items-start justify-between gap-3', open && 'mb-4 border-b border-line pb-3')}>
        <div className="min-w-0">
          <Heading className="text-[0.9375rem] font-semibold">
            {optional ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen(!open)}
                className="-m-1 inline-flex min-h-8 items-center gap-1.5 rounded-lg p-1 text-start hover:text-primary pointer-coarse:min-h-11"
              >
                <ChevronDown
                  className={cx(
                    'size-4 shrink-0 text-ink-3 transition-transform duration-200',
                    !open && 'rotate-90',
                  )}
                  aria-hidden
                />
                {title}
              </button>
            ) : (
              title
            )}
          </Heading>
          {description && <p className="mt-0.5 text-sm leading-6 text-ink-3">{description}</p>}
        </div>
        {open && actions}
      </div>
      {open && (
        <div id={bodyId} className={cx(optional && 'animate-fade-in')}>
          {children}
        </div>
      )}
    </section>
  );
}

export type FormPart = {
  id: string;
  label: string;
  icon: ReactNode;
  /** What this part of the form holds, in one line under its title. */
  description: string;
  /** A field in this part failed to save: the part is marked, and shown if none other is. */
  error?: boolean;
  /** Left out when false (a part for a feature that is off). */
  shown?: boolean;
  content: ReactNode;
};

/**
 * A long form in parts: a list of its parts beside it (above it on a phone), and one part shown at a
 * time with its title and what it is for, so every setting is plainly under the part it belongs to.
 * The open part is in the address (?part=…), so a link, a reload and Back keep it. A part with a field
 * that failed to save is marked, and opens when the failure comes. Arrow keys move along the list.
 */
export function SectionedForm({ label, parts: all }: { label: string; parts: FormPart[] }) {
  const parts = all.filter((p) => p.shown !== false);
  const [params, setParams] = useSearchParams();
  const asked = params.get('part');
  const active = parts.find((p) => p.id === asked) ?? parts[0]!;
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const open = (id: string, focus = false) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('part', id);
        return next;
      },
      { replace: true },
    );
    if (focus) tabs.current[parts.findIndex((p) => p.id === id)]?.focus();
  };
  // A failed save: show the first part with an error, unless the open part has one.
  const failing = parts.filter((p) => p.error).map((p) => p.id);
  const failingKey = failing.join(' ');
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new set of failing parts moves the form
  useEffect(() => {
    if (failing.length && !failing.includes(active.id)) open(failing[0]!);
  }, [failingKey]);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const at = parts.findIndex((p) => p.id === active.id);
    const step =
      e.key === 'ArrowDown' || e.key === 'ArrowLeft'
        ? 1
        : e.key === 'ArrowUp' || e.key === 'ArrowRight'
          ? -1
          : 0;
    const to =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? parts.length - 1
          : step
            ? (at + step + parts.length) % parts.length
            : -1;
    if (to < 0) return;
    e.preventDefault();
    open(parts[to]!.id, true);
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
      <div
        role="tablist"
        aria-label={label}
        aria-orientation="vertical"
        onKeyDown={onKeyDown}
        className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 shadow-card lg:sticky lg:top-20 lg:flex-col lg:overflow-visible"
      >
        {parts.map((p, i) => {
          const on = p.id === active.id;
          return (
            <button
              key={p.id}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`part-tab-${p.id}`}
              aria-selected={on}
              aria-controls={`part-${p.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => open(p.id)}
              className={cx(
                'relative flex min-h-10 shrink-0 items-center gap-2.5 rounded-lg px-3 text-start text-sm whitespace-nowrap transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
                on
                  ? 'bg-primary-soft font-semibold text-primary-soft-ink'
                  : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
              )}
            >
              {p.icon}
              <span className="grow truncate">{p.label}</span>
              {p.error && (
                <span className="size-2 shrink-0 rounded-full bg-bad" role="img" aria-label="خطا دارد" />
              )}
            </button>
          );
        })}
      </div>
      <section
        key={active.id}
        role="tabpanel"
        id={`part-${active.id}`}
        aria-labelledby={`part-tab-${active.id}`}
        className="animate-page-in flex min-w-0 flex-col gap-4"
      >
        <header className="flex items-start gap-3 px-1">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-ink [&_svg]:size-5">
            {active.icon}
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-bold">{active.label}</h2>
            <p className="text-sm leading-6 text-ink-2">{active.description}</p>
          </div>
        </header>
        <InPart.Provider value={true}>{active.content}</InPart.Provider>
      </section>
    </div>
  );
}

/**
 * A form's save: one button for a record that exists; for a new one, also «ذخیره و بعدی», which saves
 * and opens an empty form for the next (Ctrl+Shift+S). Ctrl+S presses the main one.
 */
export function SaveButtons({
  creating,
  busy,
  save,
  label = 'ذخیره',
}: {
  creating: boolean;
  busy: boolean;
  /** `again`: open an empty form afterwards, whatever the user's usual choice. */
  save: (again: boolean) => void;
  label?: string;
}) {
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!creating) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.code === 'KeyS' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault();
        saveRef.current(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [creating]);
  return (
    <>
      {creating && (
        <Button
          variant="secondary"
          icon={<CopyPlus className="size-4.5" />}
          disabled={busy}
          title="ذخیره و باز شدن فرم خالی برای بعدی (Ctrl+Shift+S)"
          onClick={() => save(true)}
        >
          ذخیره و بعدی
        </Button>
      )}
      <Button
        data-page-save
        icon={<Save className="size-4.5" />}
        loading={busy}
        title={`${label} (Ctrl+S)`}
        onClick={() => save(false)}
      >
        {label}
      </Button>
    </>
  );
}
