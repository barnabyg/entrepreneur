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
 * Measured with Marta only after launch (#62), and family £15,000–30,000, the grant £80,000 and
 * the bank £40,000 to fund the first batch without her: careful sprig 0.58, lumo 0.50,
 * snug 0.40; reckless 0.00 on every product (it used to win only on her pre-launch money).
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
    // At most 1 in 10 reckless wins. It won up to 12 of 120 on lumo while Marta invested before
    // launch; with her gone (#62) it wins none.
    expect(bad.win).toBeLessThanOrEqual(0.1);
    // 240 whole runs take about 4 s alone; leave room for a loaded machine or CI runner.
  }, 30_000);
});

/**
 * The angel is a real choice (#30, #62): she invests only after launch, on a pitch judged on
 * traction, with growth targets set from the revenue at the time. Over the same 60 seeds, careful
 * play that pitches whenever she will listen and takes any offer is compared with careful play
 * that never pitches: declining must score higher on at least a quarter of the seeds, and the
 * mean score from accepting must be at most 1.5 times the mean from declining.
 * Measured at the time of writing (accept vs decline):
 * - sprig: mean £203,417 vs £236,521, wins 38 vs 33, declining higher on 18 seeds;
 * - lumo: mean £246,824 vs £299,479, wins 35 vs 32, declining higher on 19 seeds;
 * - snug: mean £266,666 vs £317,388, wins 31 vs 26, declining higher on 15 seeds.
 * Her money keeps more companies alive, but the equity it costs leaves the founder less.
 */
const ANGEL_SEEDS = 60;

describe.each(PRODUCTS.map((p) => p.id))('balance: the angel on %s', (productId) => {
  it('makes taking her money a trade-off, not a free win', () => {
    let declineBetter = 0;
    let declineWins = 0;
    let acceptWins = 0;
    let acceptTotal = 0;
    let declineTotal = 0;
    for (let seed = 1; seed <= ANGEL_SEEDS; seed++) {
      const yes = play(alwaysAcceptAngel, productId, seed);
      const no = play(alwaysDeclineAngel, productId, seed);
      if (no.score > yes.score) declineBetter++;
      if (no.status === 'won') declineWins++;
      if (yes.status === 'won') acceptWins++;
      acceptTotal += yes.score;
      declineTotal += no.score;
    }
    const acceptMean = acceptTotal / ANGEL_SEEDS;
    const declineMean = declineTotal / ANGEL_SEEDS;
    if (process.env.BALANCE_LOG) {
      console.log(productId, { declineBetter, declineWins, acceptWins, acceptMean, declineMean });
    }
    expect(declineBetter).toBeGreaterThanOrEqual(ANGEL_SEEDS * 0.25);
    expect(acceptMean).toBeLessThanOrEqual(1.5 * declineMean);
    expect(declineWins).toBeGreaterThan(0);
  }, 30_000);
});
