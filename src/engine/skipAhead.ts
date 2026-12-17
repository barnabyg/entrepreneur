/**
 * Skip to the next decision: end quiet months one after another until something needs the
 * player. It stops at once on any full pop-up, bad news, a demand burst, a launch, low cash,
 * a bill the cash cannot meet, or stock too low to wait another month before reordering; and
 * it never plays the last month for you.
 */

import { scheduledBills } from './bills';
import { stockRunsShort } from './autoReorder';
import { MAX_MONTHS } from './calendar';
import { gbp } from './format';
import { blockingEvents, endMonth } from './game';
import { deferredDecisions } from './popups';
import { isLaunched, type EventKind, type GameState, type MonthReport } from './state';

/** Below this much cash, skipping stops: the same level the header shows in orange. */
export const CASH_WARNING = 10_000;
/** Good news that asks for action: a burst of demand next month the stock or ads may not meet. */
const DEMAND_BURSTS: readonly EventKind[] = ['viral', 'blogger'];
/** Most months one press of the button plays. */
export const MAX_SKIP = 12;

/** Why skipping is not safe or not possible now, or null when it is. */
export function canSkip(s: GameState): string | null {
  if (s.status !== 'playing') return 'The game is over';
  if (!isLaunched(s)) return 'Skipping opens once you are selling';
  if (blockingEvents(s).length > 0) return 'Answer the open decision first';
  if (deferredDecisions(s).length > 0) return 'A decision is waiting in your inbox';
  if (s.ops.month >= MAX_MONTHS) return 'Play the last month yourself';
  if (s.ops.cash < CASH_WARNING) return `Cash is below ${gbp(CASH_WARNING)}`;
  const dueSoon = scheduledBills(s)
    .filter((b) => b.month <= s.ops.month + 1)
    .reduce((sum, b) => sum + b.amount, 0);
  if (dueSoon > s.ops.cash) return `${gbp(dueSoon)} of bills are due within two months`;
  if (s.ops.stock === 0 && s.ops.orders.length === 0) return 'You are out of stock';
  // The last month a batch ordered now still lands in time (the auto-reorder default), unless
  // the standing order will place it this month.
  if (stockRunsShort(s)) {
    return 'Reorder now: next month a new batch may arrive after the stock runs out';
  }
  return null;
}

export interface SkipResult {
  state: GameState;
  /** One report per month played, oldest first. */
  reports: MonthReport[];
  /** Why it stopped, for the player. */
  reason: string;
}

/** Why the month just played should hand control back to the player, or null. */
function stopAfter(report: MonthReport, s: GameState): string | null {
  if (report.launch) return 'Your launch results are in';
  // Marta's checkpoints always stop, even when the pop-up budget made one a notification.
  const modal = report.events.find((e) => e.tier === 'modal' || e.kind === 'angelCheckpoint');
  if (modal) return modal.title;
  const bad = report.events.find((e) => e.tone === 'bad');
  if (bad) return bad.title;
  const burst = report.events.find((e) => DEMAND_BURSTS.includes(e.kind));
  if (burst) return burst.title;
  return canSkip(s);
}

/** End months until something needs the player (at most `limit`). Plays at least one month. */
export function skipAhead(input: GameState, limit = MAX_SKIP): SkipResult {
  const reports: MonthReport[] = [];
  let s = input;
  let reason = canSkip(s);
  if (reason) return { state: s, reports, reason };
  while (reports.length < limit) {
    const result = endMonth(s);
    s = result.state;
    reports.push(result.report);
    reason = stopAfter(result.report, s);
    if (reason) return { state: s, reports, reason };
  }
  return { state: s, reports, reason: `${limit} quiet months played` };
}
