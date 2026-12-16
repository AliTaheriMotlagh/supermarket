import { describe, expect, it } from 'vitest';
import { addKey, correction, endsWithScan, type Trail, trailOf, usKey } from './scanner.ts';

/** Types `keys` ([what the layout typed, physical key, shift]) into a field holding `start`, `gap` ms apart. */
function type(start: string, keys: [string, string, boolean][], gap: number, t0 = 1000, from?: Trail) {
  let t: Trail = from ?? trailOf(start);
  let value = start;
  keys.forEach(([typed, code, shift], i) => {
    t = addKey(t, value, typed, usKey(code, shift, false), t0 + i * gap);
    value += typed;
  });
  return { t, value };
}

// «AB-12» scanned with the Persian (Standard) layout on: Shift+A/B type marks, the digits Persian digits.
const PERSIAN_SCAN: [string, string, boolean][] = [
  ['َ', 'KeyA', true],
  ['إ', 'KeyB', true],
  ['-', 'Minus', false],
  ['۱', 'Digit1', false],
  ['۲', 'Digit2', false],
];

describe('usKey', () => {
  it('types letters, digits and marks as a US keyboard does', () => {
    expect(usKey('KeyA', true, false)).toBe('A');
    expect(usKey('KeyA', false, false)).toBe('a');
    expect(usKey('KeyA', false, true)).toBe('A');
    expect(usKey('Digit7', false, false)).toBe('7');
    expect(usKey('Digit8', true, false)).toBe('*');
    expect(usKey('Numpad3', false, false)).toBe('3');
    expect(usKey('Minus', false, false)).toBe('-');
    expect(usKey('F2', false, false)).toBeNull();
  });
});

describe('a scan typed through the Persian layout', () => {
  it('is rebuilt from the physical keys', () => {
    const { t, value } = type('', PERSIAN_SCAN, 8);
    expect(correction(t, value)).toBe('AB-12');
  });

  it('keeps what the cashier typed before it, such as a multiplier', () => {
    const first = type(
      '',
      [
        ['۳', 'Digit3', false],
        ['*', 'Digit8', true],
      ],
      300,
    );
    const { t, value } = type(first.value, PERSIAN_SCAN, 8, 5000, first.t);
    expect(correction(t, value)).toBe('۳*AB-12');
  });

  it('is left alone when already right (US layout)', () => {
    const { t, value } = type(
      '',
      [
        ['A', 'KeyA', true],
        ['1', 'Digit1', false],
        ['2', 'Digit2', false],
        ['3', 'Digit3', false],
      ],
      8,
    );
    expect(correction(t, value)).toBeNull();
  });
});

describe('a person typing', () => {
  it('is never corrected, even typing Persian', () => {
    const name: [string, string, boolean][] = [
      ['ش', 'KeyA', false],
      ['ی', 'KeyD', false],
      ['ر', 'KeyV', false],
    ];
    expect(correction(type('', name, 120).t, 'شیر')).toBeNull();
    // A quick burst too short to be a scan.
    expect(correction(type('', name, 20).t, 'شیر')).toBeNull();
  });

  it('nor when the field changed some other way (paste, edit in the middle)', () => {
    const { t } = type('', PERSIAN_SCAN, 8);
    expect(correction(t, 'something else')).toBeNull();
  });
});

describe('a Tab suffix', () => {
  it('counts as the end of a scan only right after one', () => {
    const { t, value } = type('', PERSIAN_SCAN, 8);
    const last = 1000 + 4 * 8;
    expect(endsWithScan(t, value, last + 10)).toBe(true);
    expect(endsWithScan(t, value, last + 2000)).toBe(false);
    expect(endsWithScan(type('', PERSIAN_SCAN, 200).t, value, 1000 + 4 * 200 + 10)).toBe(false);
  });
});
