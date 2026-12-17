// A change elsewhere refreshes this screen once per burst, and a refused stream is reopened later.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connection } from './connection.ts';
import { connectLive, LIVE_CHANGE, SILENT_MS } from './live.ts';

class FakeSource {
  static last: FakeSource | null = null;
  static opened = 0;
  readyState = 1;
  onerror: (() => void) | null = null;
  closed = false;
  handlers = new Map<string, (e: unknown) => void>();
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeSource.last = this;
    FakeSource.opened++;
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    this.handlers.set(type, fn);
  }
  emit(type: string, data = '{}') {
    this.handlers.get(type)?.({ data });
  }
  close() {
    this.closed = true;
  }
}

const topics: string[] = [];
const onTopic = (e: Event) => topics.push((e as CustomEvent<string>).detail);
beforeEach(() => {
  vi.useFakeTimers();
  FakeSource.opened = 0;
  topics.length = 0;
  window.addEventListener(LIVE_CHANGE, onTopic);
});
afterEach(() => {
  vi.useRealTimers();
  window.removeEventListener(LIVE_CHANGE, onTopic);
});

describe('live updates in the browser', () => {
  it('refreshes once after a burst of changes and names each area', async () => {
    const invalidateQueries = vi.fn(async () => {});
    const close = connectLive({ invalidateQueries }, FakeSource as unknown as typeof EventSource);
    expect(FakeSource.last!.url).toMatch(/^\/api\/events\?client=/);
    FakeSource.last!.emit('ready');
    expect(connection.get().online).toBe(true);
    FakeSource.last!.emit('change', '{"topic":"sales"}');
    FakeSource.last!.emit('change', '{"topic":"products"}');
    await vi.advanceTimersByTimeAsync(500);
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
    expect(invalidateQueries).toHaveBeenCalledWith({ refetchType: 'active' });
    expect(topics).toEqual(['sales', 'products']);
    close();
    expect(FakeSource.last!.closed).toBe(true);
  });

  it('shows the connection lost, and opens the stream again after a refusal', async () => {
    const close = connectLive(
      { invalidateQueries: async () => {} },
      FakeSource as unknown as typeof EventSource,
    );
    const first = FakeSource.last!;
    first.readyState = 2;
    first.onerror!();
    expect(connection.get().online).toBe(false);
    expect(first.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeSource.opened).toBe(2);
    FakeSource.last!.emit('ready');
    expect(connection.get().online).toBe(true);
    close();
  });

  it('notices a silent stream (a pulled cable) and the browser going offline, and reconnects', async () => {
    const close = connectLive(
      { invalidateQueries: async () => {} },
      FakeSource as unknown as typeof EventSource,
    );
    FakeSource.last!.emit('ready');
    // Pings keep it alive.
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(20_000);
      FakeSource.last!.emit('ping');
    }
    expect(FakeSource.opened).toBe(1);
    const silent = FakeSource.last!;
    await vi.advanceTimersByTimeAsync(SILENT_MS + SILENT_MS / 4);
    expect(connection.get().online).toBe(false);
    expect(silent.closed).toBe(true);
    expect(FakeSource.opened).toBe(2);
    FakeSource.last!.emit('ready');
    window.dispatchEvent(new Event('offline'));
    expect(connection.get().online).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(FakeSource.opened).toBe(3);
    FakeSource.last!.emit('ready');
    expect(connection.get().online).toBe(true);
    close();
  });

  it('does nothing where the browser has no event streams', () => {
    expect(connectLive({ invalidateQueries: async () => {} }, undefined)).toBeTypeOf('function');
  });
});
