import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  addDays,
  formatJalali,
  formatJalaliDateTime,
  isLeapJalaliYear,
  isoToJalali,
  jalaliMonthLength,
  jalaliToIso,
  jalaliYearBounds,
  monthKey,
  monthLabel,
  monthsBetween,
  parseJalali,
  todayIso,
  weekdayOf,
} from '../jalali.ts';

// Independent oracle: ICU's Persian calendar shipped with Node.
const icu = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
function icuJalali(iso: string) {
  const parts = icu.formatToParts(new Date(`${iso}T12:00:00Z`));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { jy: get('year'), jm: get('month'), jd: get('day') };
}

describe('Jalali calendar', () => {
  test('agrees with ICU for every day from 1990 to 2060', () => {
    let iso = '1990-01-01';
    while (iso < '2060-12-31') {
      expect(isoToJalali(iso), iso).toEqual(icuJalali(iso));
      iso = addDays(iso, 1);
    }
  });

  test('known dates', () => {
    expect(isoToJalali('2026-12-16')).toEqual({ jy: 1405, jm: 9, jd: 25 });
    expect(isoToJalali('2025-03-21')).toEqual({ jy: 1404, jm: 1, jd: 1 });
    expect(isoToJalali('2025-03-20')).toEqual({ jy: 1403, jm: 12, jd: 30 });
    expect(jalaliToIso(1405, 1, 1)).toBe('2026-03-21');
  });

  test('leap years and month lengths', () => {
    expect(isLeapJalaliYear(1403)).toBe(true);
    expect(isLeapJalaliYear(1404)).toBe(false);
    expect(isLeapJalaliYear(1408)).toBe(true);
    expect(jalaliMonthLength(1404, 12)).toBe(29);
    expect(jalaliMonthLength(1403, 12)).toBe(30);
    expect(jalaliMonthLength(1405, 7)).toBe(30);
  });

  test('round-trips any day', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1300, max: 1500 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 29 }),
        (jy, jm, jd) => {
          expect(isoToJalali(jalaliToIso(jy, jm, jd))).toEqual({ jy, jm, jd });
        },
      ),
    );
  });

  test('parses Persian and Latin input, rejecting impossible dates', () => {
    expect(parseJalali('۱۴۰۵/۹/۲۵')).toBe('2026-12-16');
    expect(parseJalali('1405-09-25')).toBe('2026-12-16');
    expect(parseJalali('14050925')).toBe('2026-12-16');
    expect(parseJalali('1404/12/30')).toBeNull();
    expect(parseJalali('1405/13/01')).toBeNull();
    expect(parseJalali('hello')).toBeNull();
  });

  test('formats', () => {
    expect(formatJalali('2026-12-16')).toBe('۱۴۰۵/۰۹/۲۵');
    expect(formatJalali('2026-12-16', 'long')).toBe('۲۵ آذر ۱۴۰۵');
    expect(formatJalali('2026-12-16', 'numeric', 'en')).toBe('1405/09/25');
    expect(formatJalaliDateTime('2026-12-16T10:00:00Z', 'en')).toBe('1405/09/25 13:30');
  });

  test('business day follows Tehran time', () => {
    expect(todayIso(new Date('2026-12-15T21:00:00Z'))).toBe('2026-12-16');
    expect(todayIso(new Date('2026-12-15T20:00:00Z'))).toBe('2026-12-15');
  });

  test('weekday and fiscal year bounds', () => {
    expect(weekdayOf('2026-12-16')).toBe(4); // چهارشنبه
    expect(jalaliYearBounds(1404)).toEqual({ start: '2025-03-21', end: '2026-03-20' });
  });
});

describe('Jalali months', () => {
  test('a month key sorts in calendar order and reads in Persian', () => {
    expect(monthKey('2026-12-17')).toBe('1405-09');
    expect(monthKey('2026-03-21')).toBe('1405-01');
    expect(monthLabel('1405-09')).toBe('آذر ۱۴۰۵');
  });

  test('months between two dates, each once, empty ones too', () => {
    // 1 Farvardin to 1 Tir 1405 is four months; 31 Khordad (21 June) is still the third.
    expect(monthsBetween('2026-03-21', '2026-06-22')).toEqual(['1405-01', '1405-02', '1405-03', '1405-04']);
    expect(monthsBetween('2026-03-21', '2026-06-21')).toEqual(['1405-01', '1405-02', '1405-03']);
    expect(monthsBetween('2026-12-17', '2026-12-17')).toEqual(['1405-09']);
    expect(monthsBetween('2026-12-18', '2026-12-17')).toEqual([]);
  });

  test('agrees with walking day by day over any range', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3000 }), fc.integer({ min: 0, max: 800 }), (start, length) => {
        const from = addDays('2020-01-01', start);
        const to = addDays(from, length);
        const slow: string[] = [];
        for (let d = from; d <= to; d = addDays(d, 1))
          if (slow.at(-1) !== monthKey(d)) slow.push(monthKey(d));
        expect(monthsBetween(from, to)).toEqual(slow);
      }),
      { numRuns: 60 },
    );
  });
});
