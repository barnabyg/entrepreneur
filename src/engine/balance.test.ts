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
 * - careful play wins between 20% and 95% of runs: good process is rewarded, never guaranteed;
 * - careful wins at least 20 points more often than reckless play;
 * - reckless play rarely wins (under 10%).
 * The floor was 35% while Marta could fund the first batch. With her only after launch (#62),
 * the first batch comes from family (£15,000–30,000), the grant (£50,000) or the bank
 * (£40,000). A bigger grant would lift careful play back over 35% (£80,000: 0.40–0.58) but
 * hands out an angel-sized cheque before launch, which is what made the game too easy.
 * Measured: careful sprig 0.35, lumo 0.33, snug 0.26; reckless 0.00 on every product.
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
    expect(good.win).toBeGreaterThan(0.2);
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
 * that never pitches. On the seeds where her money changes the score at all (often she never
 * invests, and the two runs are the same), declining must score higher on at least a quarter;
 * and the mean score from accepting must be at most 1.5 times the mean from declining.
 * Measured at the time of writing (accept vs decline):
 * - sprig: mean £169,714 vs £160,881, wins 27 vs 18, declining higher on 7 of 17 seeds;
 * - lumo: mean £178,069 vs £190,244, wins 27 vs 18, declining higher on 12 of 25 seeds;
 * - snug: mean £201,692 vs £207,151, wins 21 vs 15, declining higher on 7 of 14 seeds.
 * Her money keeps more companies alive, but the equity it costs often leaves the founder less.
 */
const ANGEL_SEEDS = 60;

describe.each(PRODUCTS.map((p) => p.id))('balance: the angel on %s', (productId) => {
  it('makes taking her money a trade-off, not a free win', () => {
    let differ = 0;
    let declineBetter = 0;
    let declineWins = 0;
    let acceptWins = 0;
    let acceptTotal = 0;
    let declineTotal = 0;
    for (let seed = 1; seed <= ANGEL_SEEDS; seed++) {
      const yes = play(alwaysAcceptAngel, productId, seed);
      const no = play(alwaysDeclineAngel, productId, seed);
      if (Math.abs(yes.score - no.score) > 1) {
        differ++;
        if (no.score > yes.score) declineBetter++;
      }
      if (no.status === 'won') declineWins++;
      if (yes.status === 'won') acceptWins++;
      acceptTotal += yes.score;
      declineTotal += no.score;
    }
    const acceptMean = acceptTotal / ANGEL_SEEDS;
    const declineMean = declineTotal / ANGEL_SEEDS;
    if (process.env.BALANCE_LOG) {
      console.log(productId, {
        differ,
        declineBetter,
        declineWins,
        acceptWins,
        acceptMean,
        declineMean,
      });
    }
    expect(differ).toBeGreaterThan(0);
    expect(declineBetter).toBeGreaterThanOrEqual(differ * 0.25);
    expect(acceptMean).toBeLessThanOrEqual(1.5 * declineMean);
    expect(declineWins).toBeGreaterThan(0);
  }, 30_000);
});
