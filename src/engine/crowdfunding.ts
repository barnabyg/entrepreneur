/** How many backers a crowdfunding campaign draws, and your odds of hitting a goal. */

import { priceMultiplier } from './economics';
import { normalCdf } from './rng';
import type { GameState } from './state';

/** Share of the market that backs a campaign priced at what people would pay. */
export const CROWDFUND_REACH = 0.0018;
/** Share of the pledges the founder receives: the platform keeps 8%. */
export const CROWDFUND_PAYOUT = 0.92;
/** Sigma of the campaign's lognormal luck. */
export const CROWDFUND_NOISE = 0.35;

/** Backers a campaign draws before luck, for a market of this size and willingness to pay. */
export function expectedPledges(price: number, market: number, wtp: number): number {
  return market * CROWDFUND_REACH * priceMultiplier(price, wtp);
}

const STEP = 0.1;
const POINTS = Array.from({ length: 81 }, (_, i) => -4 + i * STEP);
const WEIGHTS = POINTS.map((z) => Math.exp((-z * z) / 2));
const WEIGHT_SUM = WEIGHTS.reduce((a, b) => a + b, 0);

/**
 * The chance a campaign at today's price reaches `goal` backers, judged from your own estimates
 * of market size and willingness to pay (never the hidden truth), plus the campaign's luck.
 */
export function crowdfundChance(s: GameState, goal: number): number {
  const { market, wtp } = s.knowledge;
  // Market size and campaign luck are both lognormal, so together they are one lognormal.
  const sd = Math.sqrt(market.sigma ** 2 + CROWDFUND_NOISE ** 2);
  const logGoal = Math.log(Math.max(1, goal));
  let chance = 0;
  POINTS.forEach((z, i) => {
    const w = wtp.median * Math.exp(wtp.sigma * z);
    const mean = Math.log(expectedPledges(s.ops.price, market.median, w));
    chance += (WEIGHTS[i] ?? 0) * (1 - normalCdf((logGoal - mean) / sd));
  });
  return chance / WEIGHT_SUM;
}
