import { describe, expect, it } from 'vitest';
import { careful, play, reckless, type Strategy } from './bots';
import { PRODUCTS } from './products';

/**
 * Balance thresholds for the 36-month game (spec #4), over 120 seeds per product:
 * - careful play wins between 35% and 95% of runs: good process is rewarded, never guaranteed;
 * - careful wins at least 20 points more often than reckless play;
 * - reckless play rarely wins (under 10%).
 * Measured at the time of writing: careful 0.56–0.78, reckless 0.03–0.08.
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
    expect(bad.win).toBeLessThan(0.1);
    // 240 whole runs take about 4 s alone; leave room for a loaded machine or CI runner.
  }, 30_000);
});
