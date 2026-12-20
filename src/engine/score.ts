/** What the company is worth at the end of a run, and the founder's share of it: the score. */

import { gbp } from './format';
import type { GameState } from './state';

/** Company value as a multiple of trailing twelve-month operating profit. */
export const PROFIT_MULTIPLE = 4;
export const TRAILING_MONTHS = 12;

/** Operating profit over the last twelve months played (fewer if the run is shorter). */
export function trailingProfit(s: GameState): number {
  return s.history.slice(-TRAILING_MONTHS).reduce((sum, h) => sum + h.operatingProfit, 0);
}

/** Cash, stock and money owed to the company, less what the company owes on loans. */
export function netAssets(s: GameState): number {
  const receivables = s.ops.receivables.reduce((sum, r) => sum + r.amount, 0);
  const debt = s.ops.loans.reduce((sum, l) => sum + l.balance, 0);
  return s.ops.cash + s.ops.stockValue + receivables - debt;
}

/** A multiple of trailing annual profit, never below net assets and never below zero. */
export function companyValue(s: GameState): number {
  return Math.max(0, PROFIT_MULTIPLE * trailingProfit(s), netAssets(s));
}

/** How the company value is split at the end of a run. */
export interface Payout {
  value: number;
  /** What Marta takes: her money back, or her share of the value, whichever is larger. */
  investor: number;
  /** True when her money back is the larger, so investors are repaid before the founder. */
  preference: boolean;
  /** The founder's part: the score. */
  founder: number;
}

/**
 * Who gets what of the company value. Marta's shares carry a 1x non-participating liquidation
 * preference: she takes the larger of the money she put in and her stake's share of the value,
 * never more than the whole value. Everyone else holds ordinary shares and splits what she
 * leaves pro rata. Friends and family lend, so they hold no shares: today the founder is the
 * only other holder, but the split stays pro rata in case another round ever adds one.
 *
 * With V the value, I her investment, m her stake and o the founder's:
 * - if m × V ≥ I she converts and everyone shares pro rata, so the founder gets o × V, the same
 *   as with no preference at all;
 * - otherwise she takes min(V, I) and the founder gets (V − min(V, I)) × o / (1 − m), their part
 *   of the ordinary shares. The two meet at m × V = I, so the score never jumps.
 */
export function payout(s: GameState): Payout {
  const value = companyValue(s);
  const asShares = { value, preference: false, founder: value * s.ownership };
  const investor = s.investor;
  if (!investor) return { ...asShares, investor: 0 };
  const converted = investor.stake * value;
  if (converted >= investor.invested) return { ...asShares, investor: converted };
  const repaid = Math.min(value, investor.invested);
  const ordinary = 1 - investor.stake;
  const founder = ordinary > 0 ? ((value - repaid) * s.ownership) / ordinary : 0;
  return { value, investor: repaid, preference: true, founder };
}

/** The score: the founder's share of the company value, after any investor preference. */
export function founderScore(s: GameState): number {
  return payout(s).founder;
}

/** In plain words, why the founder's score is less than their stake of the value, or null
 * when Marta's preference does not bite. */
export function preferenceNote(s: GameState): string | null {
  const p = payout(s);
  if (!p.preference || !s.investor) return null;
  const why =
    'investors are repaid before founders when a company is worth little more than its cash.';
  if (p.investor < s.investor.invested) {
    return `Marta takes all ${gbp(p.value)} towards the ${gbp(s.investor.invested)} she put in: ${why} Nothing is left for you.`;
  }
  return `Marta gets her ${gbp(p.investor)} back first: ${why} Your share of the ${gbp(p.value - p.investor)} left is ${gbp(p.founder)}.`;
}
