/**
 * Barcode scanners type like a keyboard, through the computer's current keyboard layout: with the
 * Persian layout on, «ABC-123» arrives as Persian letters and digits, and Caps Lock flips the case.
 * The scanner presses the same physical keys whatever the layout, so a scan (keys far faster than a
 * person types) is rebuilt from those keys (`KeyboardEvent.code`) as a US keyboard types them, and
 * the field is corrected before its Enter is handled. In scan boxes (`data-scan`), a scanner set to
 * end with Tab instead of Enter acts as Enter. Human typing, Persian names included, is never touched.
 */

const SHIFTED_DIGITS = ')!@#$%^&*(';
const KEYS: Record<string, [string, string]> = {
  Minus: ['-', '_'],
  Equal: ['=', '+'],
  BracketLeft: ['[', '{'],
  BracketRight: [']', '}'],
  Backslash: ['\\', '|'],
  Semicolon: [';', ':'],
  Quote: ["'", '"'],
  Backquote: ['`', '~'],
  Comma: [',', '<'],
  Period: ['.', '>'],
  Slash: ['/', '?'],
  Space: [' ', ' '],
  NumpadAdd: ['+', '+'],
  NumpadSubtract: ['-', '-'],
  NumpadMultiply: ['*', '*'],
  NumpadDivide: ['/', '/'],
  NumpadDecimal: ['.', '.'],
};

/** What a physical key types on a US keyboard; null for keys a barcode never uses. */
export function usKey(code: string, shift: boolean, capsLock: boolean): string | null {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter) return shift !== capsLock ? letter : letter.toLowerCase();
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (digit) return shift && code.startsWith('Digit') ? SHIFTED_DIGITS[Number(digit[1])]! : digit[1]!;
  const k = KEYS[code];
  return k ? k[shift ? 1 : 0] : null;
}

/** Longest gap between two keys of one scan; people type slower, even in a quick burst. */
const SCAN_GAP_MS = 50;
const SCAN_MIN_KEYS = 4;

type Key = { typed: string; us: string | null; at: number };
/** The keys typed at the end of a field since its text was last known (`base`). */
export type Trail = { base: string; keys: Key[] };

export const trailOf = (value: string): Trail => ({ base: value, keys: [] });

const typedText = (t: Trail) => t.base + t.keys.map((k) => k.typed).join('');

/** One printable key; `value` is the field's text before the key. Typing elsewhere than at the end starts over. */
export function addKey(t: Trail, value: string, typed: string, us: string | null, at: number): Trail {
  const base = typedText(t) === value ? t : trailOf(value);
  return { base: base.base, keys: [...base.keys, { typed, us, at }] };
}

/** The keys of the scan the trail ends with, if it ends with one. */
function lastScan(t: Trail): Key[] | null {
  let start = t.keys.length;
  while (start > 0 && (start === t.keys.length || t.keys[start]!.at - t.keys[start - 1]!.at <= SCAN_GAP_MS))
    start--;
  const scan = t.keys.slice(start);
  return scan.length >= SCAN_MIN_KEYS ? scan : null;
}

/** True when the field ends with a scan typed just now (for a Tab suffix). */
export function endsWithScan(t: Trail, value: string, now: number): boolean {
  return typedText(t) === value && lastScan(t) !== null && now - t.keys.at(-1)!.at <= SCAN_GAP_MS * 4;
}

/** The text the field should hold instead of `value`, or null when there is nothing to correct. */
export function correction(t: Trail, value: string): string | null {
  if (typedText(t) !== value) return null;
  const scan = lastScan(t);
  if (!scan || scan.some((k) => k.us === null)) return null;
  const typed = scan.map((k) => k.typed).join('');
  const us = scan.map((k) => k.us).join('');
  if (typed === us) return null;
  const before = t.keys.slice(0, t.keys.length - scan.length).map((k) => k.typed);
  return t.base + before.join('') + us;
}

/** Sets an input's text the way typing does, so React's onChange sees it. */
function setFieldText(el: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Installs the correction for every text field of the page; returns its removal. */
export function installScannerFix(win: Window = window): () => void {
  let field: HTMLInputElement | null = null;
  let trail = trailOf('');
  let idle: ReturnType<typeof setTimeout> | undefined;

  const fix = (el: HTMLInputElement) => {
    const text = correction(trail, el.value);
    if (text === null) return false;
    setFieldText(el, text);
    trail = trailOf(text);
    return true;
  };
  /** Hands the Enter to the page after React has taken in the corrected text. */
  const enterLater = (el: HTMLInputElement) =>
    setTimeout(() =>
      el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }),
      ),
    );

  const onKey = (e: KeyboardEvent) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || !e.isTrusted || e.isComposing) return;
    if (el !== field) {
      field = el;
      trail = trailOf(el.value);
    }
    clearTimeout(idle);
    if (e.key === 'Enter') {
      if (fix(el)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        enterLater(el);
      }
    } else if (
      e.key === 'Tab' &&
      el.dataset.scan !== undefined &&
      endsWithScan(trail, el.value, e.timeStamp)
    ) {
      e.preventDefault();
      fix(el);
      trail = trailOf(el.value);
      enterLater(el);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      trail = addKey(
        trail,
        el.value,
        e.key,
        usKey(e.code, e.shiftKey, e.getModifierState('CapsLock')),
        e.timeStamp,
      );
      // A scanner that sends no Enter: correct the field once the keys stop.
      idle = setTimeout(() => el === field && fix(el), SCAN_GAP_MS * 2);
    }
  };
  win.addEventListener('keydown', onKey, true);
  return () => {
    clearTimeout(idle);
    win.removeEventListener('keydown', onKey, true);
  };
}
