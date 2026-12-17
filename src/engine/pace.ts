/** The founder's pace: a leaf module, so any system can time its stages without importing
 * the funding module. */

import type { GameState } from './state';

/** Stage times multiply by this while the founder keeps the day job. */
export const DAY_JOB_SLOWDOWN = 2;

/** How long a stage of `base` months takes at the founder's current pace. */
export function stageMonths(s: GameState, base: number): number {
  return s.funding.dayJob ? base * DAY_JOB_SLOWDOWN : base;
}
