/** What the company is worth at the end of a run, and the founder's share of it: the score. */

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

/** The score: the founder's share of the company value. */
export function founderScore(s: GameState): number {
  return companyValue(s) * s.ownership;
}
