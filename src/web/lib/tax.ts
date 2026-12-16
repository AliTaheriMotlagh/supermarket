import type { TaxStatus } from '#contracts/moadian.ts';
import type { Tone } from '#ui/index.ts';

/** Badge colour of a سامانه مؤدیان status. */
export const TAX_TONE: Record<TaxStatus, Tone> = {
  queued: 'neutral',
  sent: 'info',
  success: 'good',
  failed: 'bad',
};
