// What kind of device the app runs on. Phones and tablets get the camera barcode scanner and no
// keyboard hints; computers — Windows, macOS, Linux and the desktop app — never get the camera, even
// with a touch screen (a touch register has a USB scanner and a keyboard).
import { isDesktop } from './desktop.ts';

type NavigatorLike = Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & {
  userAgentData?: { mobile?: boolean };
};

/** A phone or tablet: Android, iPhone, iPad (which calls itself a Mac, but a Mac has no touch). */
export function isMobileDevice(nav: NavigatorLike = navigator, desktopApp = isDesktop()): boolean {
  if (desktopApp) return false;
  if (nav.userAgentData?.mobile) return true;
  const ua = nav.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini|IEMobile/i.test(ua)) return true;
  return /Macintosh/.test(ua) && nav.maxTouchPoints > 1;
}

let cached: boolean | null = null;
/** The answer for this device, worked out once. */
export const onMobile = (): boolean => {
  cached ??= isMobileDevice();
  return cached;
};

/** Marks <html data-device> so the stylesheet can hide what a device has no use for. */
export function markDevice(): void {
  document.documentElement.dataset.device = onMobile() ? 'mobile' : 'desktop';
}
