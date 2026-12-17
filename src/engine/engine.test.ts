import { describe, expect, it } from 'vitest';
import { chooseMaterial } from './design';
import { OVERHEAD_PRE_LAUNCH, priceMultiplier, unitCostFor } from './economics';
import { forecastCash, forecastSellingMonth } from './forecast';
import {
  buildPrototype,
  buyResearch,
  endMonth,
  newGame,
  orderQuote,
  placeOrder,
  setAdBudget,
  STARTING_CASH,
} from './game';
import { askFamily, quitDayJob } from './funding';
import { range90, refine } from './knowledge';
import { chooseMethod } from './manufacturing';
import { analyse } from './postmortem';
import { normal, normalCdf, percentile, stream } from './rng';
import type { GameState } from './state';

function advance(s: GameState, months: number): GameState {
  let state = s;
  for (let i = 0; i < months; i++) state = endMonth(state).state;
  return state;
}

describe('rng', () => {
  it('is deterministic per stream and differs between streams', () => {
    const a = stream(7, 'sales', 3);
    const b = stream(7, 'sales', 3);
    const c = stream(7, 'events', 3);
    const first = a();
    expect(b()).toBe(first);
    expect(c()).not.toBe(first);
  });

  it('has a sensible normal CDF', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.645)).toBeCloseTo(0.95, 3);
    expect(normalCdf(-1.645)).toBeCloseTo(0.05, 3);
  });

  it('draws standard normals', () => {
    const rng = stream(1, 'test');
    const xs = Array.from({ length: 4000 }, () => normal(rng));
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const variance = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length;
    expect(Math.abs(mean)).toBeLessThan(0.06);
    expect(variance).toBeGreaterThan(0.9);
    expect(variance).toBeLessThan(1.1);
  });

  it('interpolates percentiles', () => {
    expect(percentile([0, 10], 0.5)).toBe(5);
    expect(percentile([1, 2, 3], 1)).toBe(3);
  });
});

describe('economics', () => {
  it('sells more when cheaper than willingness to pay', () => {
    expect(priceMultiplier(30, 30)).toBeCloseTo(1, 6);
    expect(priceMultiplier(20, 30)).toBeGreaterThan(1.5);
    expect(priceMultiplier(40, 30)).toBeLessThan(0.3);
  });

  it('gives volume discounts', () => {
    expect(unitCostFor(1000, 10)).toBeCloseTo(10, 6);
    expect(unitCostFor(10_000, 10)).toBeLessThan(unitCostFor(500, 10));
  });
});

describe('knowledge', () => {
  it('refining never widens an estimate', () => {
    const e = { median: 100, sigma: 0.1, source: 'x' };
    expect(refine(e, 50, 0.3, 0, 'y')).toBe(e);
  });

  it('a refined range contains the truth when the reading is typical', () => {
    const e = refine({ median: 100, sigma: 0.6, source: 'x' }, 140, 0.1, 0.5, 'y');
    const [lo, hi] = range90(e);
    expect(lo).toBeLessThan(140);
    expect(hi).toBeGreaterThan(140);
    expect(hi / lo).toBeLessThan(1.5);
  });
});

describe('game', () => {
  it('generates the same hidden world from the same seed', () => {
    expect(newGame('sprig', 42).world).toEqual(newGame('sprig', 42).world);
    expect(newGame('sprig', 42).world).not.toEqual(newGame('sprig', 43).world);
  });

  it('charges only overhead in an idle pre-launch month', () => {
    const { state } = endMonth(quitDayJob(newGame('sprig', 1)));
    expect(state.ops.cash).toBe(STARTING_CASH - OVERHEAD_PRE_LAUNCH);
    expect(state.ops.month).toBe(2);
  });

  it('research narrows the estimate at month end', () => {
    const s = buyResearch(newGame('sprig', 5), 'survey');
    expect(s.ops.cash).toBe(STARTING_CASH - 2_500);
    // On the day job it takes two months.
    const after = endMonth(endMonth(s).state).state;
    expect(after.knowledge.wtp.sigma).toBeLessThan(s.knowledge.wtp.sigma);
    expect(after.knowledge.wtp.source).toBe('Customer survey');
  });

  it('takes a deposit, delivers after the lead time and collects the balance', () => {
    let s = advance(
      buildPrototype(
        chooseMethod(
          chooseMaterial(askFamily(quitDayJob(newGame('sprig', 9))), 'glass'),
          'smallBatch',
        ),
      ),
      2,
    );
    expect(s.prototype.status).toBe('done');
    const { unitCost, deposit } = orderQuote(s, 500);
    const before = s.ops.cash;
    const orderMonth = s.ops.month;
    s = placeOrder(s, 500);
    expect(s.ops.cash).toBeCloseTo(before - deposit, 6);
    // A random customs delay may push delivery back, never earlier than the lead time.
    let report = endMonth(s).report;
    for (let i = 0; i < 4 && report.core.arrivedUnits === 0; i++) {
      ({ state: s, report } = endMonth(s));
    }
    expect(report.month).toBeGreaterThanOrEqual(orderMonth + 1);
    expect(report.core.arrivedUnits).toBe(500);
    expect(report.core.balancePaid).toBeCloseTo(500 * unitCost - deposit, 6);
    expect(report.launch).not.toBeNull();
    expect(report.luck).toBeCloseTo(normalCdf(normal(stream(s.seed, 'sales', report.month))), 10);
  });

  it('charges exactly the firm quote the order dialog shows', () => {
    let s = advance(
      buildPrototype(
        chooseMethod(
          chooseMaterial(askFamily(quitDayJob(newGame('sprig', 87067))), 'glass'),
          'smallBatch',
        ),
      ),
      2,
    );
    expect(s.prototype.status).toBe('done');
    const quote = orderQuote(s, 500);
    // The quote is the maker's real price, not the player's estimate, which it reports alongside.
    expect(quote.unitCost).toBeCloseTo(unitCostFor(500, s.world.unitCost), 9);
    expect(quote.estimatedUnitCost).toBeCloseTo(unitCostFor(500, s.knowledge.unitCost.median), 9);
    expect(quote.total).toBeCloseTo(500 * quote.unitCost, 9);
    expect(quote.deposit + quote.balance).toBeCloseTo(quote.total, 9);
    const before = s.ops.cash;
    s = placeOrder(s, 500);
    expect(before - s.ops.cash).toBeCloseTo(quote.deposit, 9);
    const order = s.ops.orders.at(-1);
    expect(order?.unitCost).toBeCloseTo(quote.unitCost, 9);
    expect(order?.balanceDue).toBeCloseTo(quote.balance, 9);
  });

  it('keeps event luck independent of unrelated decisions', () => {
    const base = advance(newGame('sprig', 21), 1);
    const a = endMonth(setAdBudget(base, 0)).report.events.map((e) => e.kind);
    const b = endMonth(setAdBudget(base, 5000)).report.events.map((e) => e.kind);
    expect(a).toEqual(b);
  });

  it('ends the game when cash runs out', () => {
    let s = newGame('sprig', 3);
    s = { ...s, ops: { ...s.ops, cash: 100 } };
    const { state } = endMonth(s);
    expect(state.status).toBe('lost');
    expect(analyse(state).headline).toMatch(/ran out of cash/);
  });
});

describe('forecasts', () => {
  it('produces ordered cash bands', () => {
    const s = newGame('lumo', 4);
    for (const p of forecastCash(s.ops, s.knowledge, s.seed, 4, 60)) {
      expect(p.p5).toBeLessThanOrEqual(p.p25);
      expect(p.p25).toBeLessThanOrEqual(p.p50);
      expect(p.p50).toBeLessThanOrEqual(p.p75);
      expect(p.p75).toBeLessThanOrEqual(p.p95);
    }
  });

  it('research makes the sales forecast narrower', () => {
    const s = newGame('sprig', 8);
    const guess = forecastSellingMonth(s.ops, s.knowledge, s.seed, 5000, 10, 300).samples;
    const sure = {
      ...s.knowledge,
      wtp: { ...s.knowledge.wtp, sigma: 0.05 },
      market: { ...s.knowledge.market, sigma: 0.05 },
      cac: { ...s.knowledge.cac, sigma: 0.05 },
    };
    const known = forecastSellingMonth(s.ops, sure, s.seed, 5000, 10, 300).samples;
    const spread = (xs: number[]) => percentile(xs, 0.95) - percentile(xs, 0.05);
    expect(spread(known)).toBeLessThan(spread(guess) * 0.7);
  });
});
