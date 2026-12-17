/**
 * The pop-up budget: full pop-ups stay scarce, so a month shows at most two. Systems, dice
 * and offers raise events at whatever tier they like; `applyPopupBudget` runs once at the end
 * of the month, when every candidate is known, and decides which ones really pop up.
 */

import type { GameEvent, GameState } from './state';

export const POPUPS_PER_MONTH = 2;

/** Decisions first, then bad news, then the rest; ties keep the order they were raised in. */
function rank(e: GameEvent): number {
  if (e.choices.length > 0) return 0;
  return e.tone === 'bad' ? 1 : 2;
}

/** Decisions held back from an earlier month: in the inbox, waiting for a free slot. */
export function deferredDecisions(s: GameState): GameEvent[] {
  return s.inbox.filter((e) => e.tier === 'inbox' && e.choices.length > 0);
}

/**
 * Keep this month's full pop-ups within the budget (mutates `s` and the events). Decisions
 * deferred from earlier months go first. Extra decisions wait in the inbox for next month;
 * extra moments become notifications.
 */
export function applyPopupBudget(s: GameState, events: readonly GameEvent[]): void {
  const fresh = events
    .filter((e) => e.tier === 'modal')
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
    .map(({ e }) => e);
  let slots = POPUPS_PER_MONTH;
  for (const e of [...deferredDecisions(s), ...fresh]) {
    if (slots > 0) {
      e.tier = 'modal';
      slots--;
    } else if (e.choices.length > 0) {
      e.tier = 'inbox';
    } else {
      e.tier = 'toast';
      s.inbox = s.inbox.filter((x) => x.id !== e.id);
    }
  }
}
