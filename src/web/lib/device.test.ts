import { describe, expect, it } from 'vitest';
import { isMobileDevice } from './device.ts';

const nav = (userAgent: string, maxTouchPoints = 0, mobile?: boolean) => ({
  userAgent,
  maxTouchPoints,
  userAgentData: mobile === undefined ? undefined : { mobile },
});

describe('isMobileDevice', () => {
  it('phones and tablets are mobile', () => {
    expect(
      isMobileDevice(
        nav('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36'),
        false,
      ),
    ).toBe(true);
    // Android tablets: Chrome reports mobile=false, the UA still names Android.
    expect(
      isMobileDevice(
        nav('Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 Chrome/131', 10, false),
        false,
      ),
    ).toBe(true);
    expect(
      isMobileDevice(
        nav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15', 5),
        false,
      ),
    ).toBe(true);
    // iPadOS asks for desktop sites and says «Macintosh»; only its touch points give it away.
    expect(
      isMobileDevice(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 5), false),
    ).toBe(true);
  });

  it('computers are not, even with a touch screen', () => {
    // A Windows touch register.
    expect(
      isMobileDevice(
        nav('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131', 10, false),
        false,
      ),
    ).toBe(false);
    expect(
      isMobileDevice(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131', 0, false), false),
    ).toBe(false);
    expect(isMobileDevice(nav('Mozilla/5.0 (X11; Linux x86_64) Chrome/131', 0), false)).toBe(false);
  });

  it('the desktop app never is', () => {
    expect(isMobileDevice(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)', 5, true), true)).toBe(
      false,
    );
  });
});
