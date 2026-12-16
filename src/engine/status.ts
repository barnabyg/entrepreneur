/** How a run ends. One place for every win and loss rule, checked at the end of each month. */

import type { GameState, Status } from './state';

export const MAX_MONTHS = 36;
export const WIN_STREAK = 3;

/**
 * The status after this month's turn. Called by `endMonth` once every system has run;
 * `ops.month` has already moved on to next month. Add new end conditions here.
 */
export function resolveStatus(s: GameState): Status {
  if (s.ops.cash < 0) return 'lost';
  if (s.stats.profitableStreak >= WIN_STREAK) return 'won';
  if (s.ops.month > MAX_MONTHS) return 'timeout';
  return s.status;
}
