// When the start page sends someone to the setup wizard. Kept apart from the wizard so the start
// page does not load the wizard's code for everyone.
import { DEFAULT_SETTINGS, type Settings } from '#contracts/settings.ts';

/** Set once the short tour of the program has been seen (or the wizard finished instead). */
export const TOUR_SEEN = 'welcome-seen';

/** Set by the setup wizard's «بعداً»: the start page stops sending this browser to the wizard. */
export const WELCOME_LATER = 'welcome-later';

/**
 * A new store's owner (the one who may change settings) starts in the wizard until the store has a
 * name, unless it is the demo store or they chose «بعداً» in this browser.
 */
export function needsWelcome(owner: boolean, settings: Settings, later: boolean): boolean {
  return owner && !later && !settings.demo && settings.store.name === DEFAULT_SETTINGS.store.name;
}
