/** How a run ends. One place for every win and loss rule, checked at the end of each month. */

import { MAX_MONTHS } from './calendar';
import type { GameState, Status } from './state';
import { taxSettled } from './tax';

export { MAX_MONTHS } from './calendar';

/**
 * The status after this month's turn. Called by `endMonth` once every system has run;
 * `ops.month` has already moved on to next month. Add new end conditions here.
 */
export function resolveStatus(s: GameState): Status {
  if (s.ops.cash < 0 || s.tax.failed) return 'lost';
  // Winning needs the year 2 profit tax (due in month 33) paid.
  if (s.ops.month > MAX_MONTHS) return taxSettled(s, 2) ? 'won' : 'lost';
  return s.status;
}
