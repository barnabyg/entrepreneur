import { describe, expect, it } from 'vitest';
import { crowdfundChance } from './crowdfunding';
import { newGame } from './game';
import type { GameState } from './state';

/** A game where you are almost certain the market is 200,000 people who pay £40, priced at £40. */
function certain(): GameState {
  const s = newGame('sprig', 1);
  s.ops.price = 40;
  s.knowledge.market = { median: 200_000, sigma: 0.001, source: 'Test' };
  s.knowledge.wtp = { median: 40, sigma: 0.001, source: 'Test' };
  return s;
}

describe('crowdfunding odds', () => {
  it('is a coin flip when the goal is the expected number of backers', () => {
    // 0.18% of 200,000 people back a product priced at what they would pay: 360.
    expect(crowdfundChance(certain(), 360)).toBeCloseTo(0.5, 2);
  });

  it('falls to about one in six for a goal one noise step above the expectation', () => {
    // Campaign luck is lognormal with sigma 0.35: e^0.35 × 360 ≈ 510 is one standard deviation up.
    expect(crowdfundChance(certain(), 510)).toBeCloseTo(0.16, 2);
  });

  it('gets harder as the goal rises', () => {
    const s = newGame('sprig', 3);
    const [a, b, c] = [150, 300, 600].map((g) => crowdfundChance(s, g));
    expect(a).toBeGreaterThan(b ?? 1);
    expect(b).toBeGreaterThan(c ?? 1);
    expect(c).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(1);
  });

  it('comes from what you believe, not the hidden truth', () => {
    const s = certain();
    const before = crowdfundChance(s, 300);
    s.world.market *= 10;
    s.world.wtp *= 3;
    expect(crowdfundChance(s, 300)).toBe(before);
    s.knowledge.market = { ...s.knowledge.market, median: 100_000 };
    expect(crowdfundChance(s, 300)).toBeLessThan(before);
  });
});
