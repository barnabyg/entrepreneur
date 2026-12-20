import { describe, expect, it } from 'vitest';
import {
  alwaysAcceptAngel,
  alwaysDeclineAngel,
  careful,
  play,
  reckless,
  type Strategy,
} from './bots';
import { PRODUCTS } from './products';

/**
 * Balance thresholds for the 36-month game (spec #4), over 120 seeds per product:
 * - careful play wins between 35% and 95% of runs: good process is rewarded, never guaranteed;
 * - careful wins at least 20 points more often than reckless play;
 * - reckless play rarely wins (under 10%).
 * Measured with family money repaid on profit (#61): careful 0.53–0.73, reckless 0.03–0.10.
 * Log the numbers with `BALANCE_LOG=1 npx vitest run balance --silent=false`.
 */
const SEEDS = 120;

function summarise(strategy: Strategy, productId: string) {
  const counts = { won: 0, lost: 0, playing: 0 };
  let months = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = play(strategy, productId, seed);
    counts[r.status]++;
    months += r.months;
  }
  return { win: counts.won / SEEDS, lost: counts.lost / SEEDS, months: months / SEEDS };
}

describe.each(PRODUCTS.map((p) => p.id))('balance: %s', (productId) => {
  it('rewards good process without guaranteeing success', () => {
    const good = summarise(careful, productId);
    const bad = summarise(reckless, productId);
    if (process.env.BALANCE_LOG) console.log(productId, { careful: good, reckless: bad });
    expect(good.win).toBeGreaterThan(bad.win + 0.2);
    expect(good.win).toBeLessThan(0.95);
    expect(good.win).toBeGreaterThan(0.35);
    // At most 1 in 10 reckless wins. Reckless lumo sits at exactly 12 of 120 seeds since
    // moulded orders (made locally, no customs risk) stopped being held at customs (#48).
    expect(bad.win).toBeLessThanOrEqual(0.1);
    // 240 whole runs take about 4 s alone; leave room for a loaded machine or CI runner.
  }, 30_000);
});

/**
 * The angel is a real choice (#30): her growth targets make taking the money costly when the
 * shop can't meet them. Over the same seeds, always accepting must not beat always declining on
 * every run, and declining must still win some runs. Measured with family money repaid on profit
 * (#61), over 60 seeds: declining scores higher on 1–2 seeds and wins 3–6 runs, accepting wins
 * 35–41.
 */
const ANGEL_SEEDS = 60;

describe.each(PRODUCTS.map((p) => p.id))('balance: the angel on %s', (productId) => {
  it('makes taking her money a trade-off, not a free win', () => {
    let declineBetter = 0;
    let declineWins = 0;
    let acceptWins = 0;
    for (let seed = 1; seed <= ANGEL_SEEDS; seed++) {
      const yes = play(alwaysAcceptAngel, productId, seed);
      const no = play(alwaysDeclineAngel, productId, seed);
      if (no.score > yes.score) declineBetter++;
      if (no.status === 'won') declineWins++;
      if (yes.status === 'won') acceptWins++;
    }
    if (process.env.BALANCE_LOG) {
      console.log(productId, { declineBetter, declineWins, acceptWins });
    }
    expect(declineBetter).toBeGreaterThan(0);
    expect(declineWins).toBeGreaterThan(0);
  }, 30_000);
});
