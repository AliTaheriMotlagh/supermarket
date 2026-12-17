// The dashboard's arrangement: a sensible start, settings each kind of widget accepts, and moving a
// widget by pointer or keys.
import { describe, expect, it } from 'vitest';
import { DashboardLayout } from '#contracts/preferences.ts';
import {
  chartOf,
  chartOptions,
  defaultLayout,
  dropTarget,
  move,
  newWidget,
  periodOf,
  titleOf,
} from './layout.ts';

describe('the default dashboard', () => {
  it('is a valid layout of distinct widgets', () => {
    const layout = defaultLayout();
    expect(DashboardLayout.parse(layout)).toEqual(layout);
    const ids = layout.widgets.map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(layout.widgets.map((w) => titleOf(w))).toContain('فروش بر حسب ساعت روز');
  });
});

describe('a widget’s settings', () => {
  it('takes only a chart its kind can draw, and its kind’s period by default', () => {
    const trend = newWidget('trend', []);
    expect(chartOf(trend)).toBe('line');
    expect(chartOf({ ...trend, chart: 'share' })).toBe('line');
    expect(chartOf({ ...trend, chart: 'area' })).toBe('area');
    expect(periodOf(trend)).toBe('days30');
    expect(chartOf(newWidget('tasks', []))).toBeNull();
    expect(periodOf(newWidget('aging', []))).toBeNull();
  });

  it('draws hours and weekdays as columns or a table, in their order', () => {
    const hours = newWidget('breakdown', [], { by: 'hour', chart: 'bars' });
    expect(chartOf(hours)).toBe('column');
    expect(chartOptions(hours).map((c) => c.value)).toEqual(['column', 'table']);
    expect(chartOf({ ...hours, chart: 'table' })).toBe('table');
    expect(chartOf({ ...hours, by: 'product' })).toBe('bars');
  });

  it('names a breakdown by what it counts', () => {
    expect(titleOf(newWidget('breakdown', [], { by: 'supplier' }))).toBe('خرید بر حسب تأمین‌کننده');
    expect(titleOf(newWidget('breakdown', [], { by: 'expense' }))).toBe('هزینه بر حسب حساب هزینه');
    expect(titleOf(newWidget('aging', [], { side: 'payable' }))).toBe('سن بدهی به تأمین‌کنندگان');
  });

  it('gets an id no other widget has', () => {
    const list = defaultLayout().widgets;
    const ids = new Set(list.map((w) => w.id));
    for (let i = 0; i < 50; i++) expect(ids.has(newWidget('today', list).id)).toBe(false);
  });
});

describe('moving a widget', () => {
  it('moves one place or to either end, never out of the list', () => {
    expect(move(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(move(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(move(['a', 'b', 'c'], 1, 99)).toEqual(['a', 'c', 'b']);
    expect(move(['a', 'b', 'c'], 1, -5)).toEqual(['b', 'a', 'c']);
    expect(move(['a', 'b'], 7, 0)).toEqual(['a', 'b']);
  });

  it('drops where the pointer is, or beside the nearest widget', () => {
    // Two rows of two, right to left: a b / c d.
    const boxes = [
      { id: 'a', left: 500, top: 0, right: 900, bottom: 200 },
      { id: 'b', left: 0, top: 0, right: 400, bottom: 200 },
      { id: 'c', left: 500, top: 300, right: 900, bottom: 500 },
      { id: 'd', left: 0, top: 300, right: 400, bottom: 500 },
    ];
    expect(dropTarget(boxes, 'a', 100, 400)).toBe(3);
    expect(dropTarget(boxes, 'a', 700, 100)).toBeNull();
    expect(dropTarget(boxes, 'b', 880, 250)).toBe(0); // in the gap, nearest is «a»
  });
});
