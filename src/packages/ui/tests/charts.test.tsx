// Charts: round axes that reach below zero, a part-to-whole bar that folds its tail, and lines whose
// every series is named and readable from the keyboard.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LineChart, niceRange, niceTicks, SegmentedBar } from '../index.ts';

afterEach(cleanup);

describe('axis ticks', () => {
  it('runs from zero up in round steps', () => {
    expect(niceTicks(95)).toEqual([0, 25, 50, 75, 100]);
    expect(niceRange(0, 95)).toEqual([0, 25, 50, 75, 100]);
  });

  it('spans a loss as well as a profit, with zero among the ticks', () => {
    const t = niceRange(-30, 70);
    expect(t).toContain(0);
    expect(t[0]).toBeLessThanOrEqual(-30);
    expect(t.at(-1)).toBeGreaterThanOrEqual(70);
    expect(niceRange(-80, -10)).toEqual([-80, -60, -40, -20, 0]);
  });
});

describe('SegmentedBar', () => {
  const format = (v: number) => `${v} تومان`;

  it('prints each part’s share and reads as one picture of every part with its amount', () => {
    render(
      <SegmentedBar
        format={format}
        parts={[
          { key: 'cash', label: 'نقد', value: 600 },
          { key: 'card', label: 'کارتخوان', value: 400 },
        ]}
      />,
    );
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'سهم از کل: نقد 600 تومان (۶۰٪)، کارتخوان 400 تومان (۴۰٪)',
    );
    expect(screen.getByText('۶۰٪')).toBeTruthy();
    // The blocks are drawing, not controls: nothing to tab to or to tap in vain.
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('folds more than six parts into «سایر» and leaves out parts at zero', () => {
    const parts = [9, 8, 7, 6, 5, 4, 3, 0].map((v, i) => ({ key: i, label: `بخش ${i}`, value: v }));
    render(<SegmentedBar format={format} parts={parts} />);
    expect(screen.getByText('سایر')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/، سایر 7 تومان/);
    expect(screen.queryByText('بخش 7')).toBeNull();
  });

  it('lists each part’s amount and share under the bar when asked', () => {
    render(
      <SegmentedBar
        values
        format={format}
        parts={[
          { key: 'cash', label: 'نقد', value: 600 },
          { key: 'card', label: 'کارتخوان', value: 400 },
        ]}
      />,
    );
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(['نقد600 تومان۶۰٪', 'کارتخوان400 تومان۴۰٪']);
  });

  it('says so when there is nothing to split', () => {
    render(<SegmentedBar format={format} parts={[{ key: 1, label: 'نقد', value: 0 }]} />);
    expect(screen.getByText('داده‌ای نیست')).toBeTruthy();
  });
});

describe('LineChart', () => {
  it('names two series in a legend and reads both at the focused point', () => {
    render(
      <LineChart
        labels={['۱', '۲', '۳']}
        series={[
          { name: 'دریافت', values: [10, 20, 30] },
          { name: 'پرداخت', values: [5, 15, 25] },
        ]}
        valueLabel={(v) => `${v} ت`}
      />,
    );
    expect(screen.getAllByText('دریافت').length).toBeGreaterThan(0);
    const chart = screen.getByRole('img', { name: 'نمودار روند' });
    fireEvent.focus(chart);
    expect(screen.getByText('30 ت')).toBeTruthy();
    expect(screen.getByText('25 ت')).toBeTruthy();
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(screen.getByText('20 ت')).toBeTruthy();
  });

  it('draws a lone series without a legend', () => {
    render(
      <LineChart labels={['۱', '۲']} series={[{ name: 'فروش', values: [1, 2] }]} valueLabel={String} area />,
    );
    expect(screen.queryByText('فروش')).toBeNull();
  });
});
