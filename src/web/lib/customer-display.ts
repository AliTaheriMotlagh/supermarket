// The customer display (نمایشگر مشتری): a second window, usually on a monitor facing the customer,
// that shows what the register is ringing up. The register and the display talk over a
// BroadcastChannel, so they need the same browser (or the desktop app) on the same computer and no
// server round trip; a display opened late asks for the current state and is answered at once.
import { desktop, isDesktop } from './desktop.ts';

export type DisplayLine = { key: string; name: string; qty: number; unit: string; total: number };
export type DisplayState =
  | { kind: 'idle' }
  | { kind: 'cart'; lines: DisplayLine[]; discount: number; savings: number; total: number }
  | { kind: 'paid'; total: number; change: number }
  /** A QR code the customer scans to pay the whole amount on their phone. */
  | { kind: 'qr'; url: string; total: number }
  /** From the device check: the display shows a test card so the cashier sees it works. */
  | { kind: 'test'; at: number };

type Message = { type: 'state'; state: DisplayState } | { type: 'hello' };

const CHANNEL = 'customer-display';
export const DISPLAY_PATH = '/customer-display';

const open = (): BroadcastChannel | null =>
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);

/**
 * The register's end: `show` sends a state (and repeats it to a display that says hello later);
 * `close` stops answering. A register keeps one for as long as it is on screen.
 */
export function displayPublisher() {
  const channel = open();
  let last: DisplayState = { kind: 'idle' };
  if (channel)
    channel.onmessage = (e: MessageEvent<Message>) => {
      if (e.data?.type === 'hello') channel.postMessage({ type: 'state', state: last } satisfies Message);
    };
  return {
    show(state: DisplayState) {
      last = state;
      channel?.postMessage({ type: 'state', state } satisfies Message);
    },
    close: () => channel?.close(),
  };
}

/** The display's end: every state the register sends; returns the unsubscribe. */
export function subscribeDisplay(onState: (state: DisplayState) => void): () => void {
  const channel = open();
  if (!channel) return () => {};
  channel.onmessage = (e: MessageEvent<Message>) => {
    if (e.data?.type === 'state') onState(e.data.state);
  };
  channel.postMessage({ type: 'hello' } satisfies Message);
  return () => channel.close();
}

/** Sends one state without keeping a publisher (the device check's test card). */
export function sendDisplay(state: DisplayState): void {
  const channel = open();
  channel?.postMessage({ type: 'state', state } satisfies Message);
  channel?.close();
}

type ScreenInfo = { availLeft: number; availTop: number; availWidth: number; availHeight: number };
type ScreenDetails = { screens: ScreenInfo[]; currentScreen: ScreenInfo };

/**
 * Opens the display: in the desktop app full screen on another monitor; in Chrome on another
 * monitor too once the browser is allowed to place windows (Window Management); otherwise as a
 * window the cashier drags to the customer's monitor. False if the browser blocked the window.
 */
export async function openCustomerDisplay(): Promise<boolean> {
  const url = new URL(DISPLAY_PATH, location.origin).href;
  if (isDesktop()) {
    await desktop('open_window', {
      url,
      label: 'customer-display',
      title: 'نمایشگر مشتری',
      secondScreen: true,
    });
    return true;
  }
  let features = 'popup,width=1024,height=700';
  const getDetails = (window as unknown as { getScreenDetails?: () => Promise<ScreenDetails> })
    .getScreenDetails;
  if (getDetails) {
    try {
      const details = await getDetails.call(window);
      const other = details.screens.find((s) => s !== details.currentScreen);
      if (other)
        features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
    } catch {
      // Not allowed to see the screens: an ordinary window.
    }
  }
  return window.open(url, 'customer-display', features) !== null;
}
