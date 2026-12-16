import { describe, expect, it } from 'vitest';
import { careful, play, reckless, type Strategy } from './bots';
import { PRODUCTS } from './products';

const SEEDS = 120;

function summarise(strategy: Strategy, productId: string) {
  const counts = { won: 0, lost: 0, timeout: 0, playing: 0 };
  let months = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = play(strategy, productId, seed);
    counts[r.status]++;
    months += r.months;
  }
  return {
    win: counts.won / SEEDS,
    lost: counts.lost / SEEDS,
    timeout: counts.timeout / SEEDS,
    months: months / SEEDS,
  };
}

describe.each(PRODUCTS.map((p) => p.id))('balance: %s', (productId) => {
  it('rewards good process without guaranteeing success', () => {
    const good = summarise(careful, productId);
    const bad = summarise(reckless, productId);
    if (process.env.BALANCE_LOG) console.log(productId, { careful: good, reckless: bad });
    expect(good.win).toBeGreaterThan(bad.win + 0.2);
    expect(good.win).toBeLessThan(0.95);
    expect(good.win).toBeGreaterThan(0.35);
  });
});
