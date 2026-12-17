import { describe, expect, it } from 'vitest';
import { buildBusinessCase } from './businessCase';
import { chooseMaterial } from './design';
import { unitCostFor } from './economics';
import { quitDayJob } from './funding';
import { buildPrototype, endMonth, newGame, placeOrder } from './game';
import { chooseMethod } from './manufacturing';
import type { GameState } from './state';
import { factoryCost, unitEconomics } from './unitEconomics';

function advance(s: GameState, n: number): GameState {
  let state = s;
  for (let i = 0; i < n; i++) state = endMonth(state).state;
  return state;
}

/** Glass Sprig in small batches, prototype finished, plenty of cash. */
function prototyped(seed: number): GameState {
  const s = structuredClone(chooseMaterial(quitDayJob(newGame('sprig', seed)), 'glass'));
  s.ops.cash = 200_000;
  return advance(buildPrototype(chooseMethod(s, 'smallBatch')), 2);
}

describe('factory cost per unit', () => {
  it('is the cost of the stock you hold', () => {
    const s = structuredClone(newGame('sprig', 1));
    s.ops.stock = 400;
    s.ops.stockValue = 400 * 20.82;
    expect(factoryCost(s)).toEqual({ perUnit: 20.82, source: 'stock' });
  });

  it('follows the stock on its way, not the method you just switched to', () => {
    const ordered = placeOrder(prototyped(3), 500);
    const paid = ordered.ops.orders[0]?.unitCost ?? 0;
    expect(paid).toBeGreaterThan(0);
    const switched = chooseMethod(ordered, 'injection');
    expect(factoryCost(switched)).toEqual({ perUnit: paid, source: 'order' });
  });

  it('is your estimate at the default order size when you hold and await nothing', () => {
    const s = prototyped(3);
    // Small batch: 100, 250 or 500 units; the order dialog opens on 250.
    expect(factoryCost(s).source).toBe('estimate');
    expect(factoryCost(s).perUnit).toBeCloseTo(unitCostFor(250, s.knowledge.unitCost.median), 9);
  });
});

describe('profit per unit', () => {
  it('splits the price into VAT, returns, factory, shipping and margin', () => {
    const s = structuredClone(newGame('sprig', 1));
    s.ops.price = 60;
    s.ops.vatRate = 0.2;
    s.ops.shippingPerUnit = 4;
    s.ops.stock = 100;
    s.ops.stockValue = 100 * 20;
    s.knowledge.defect = { ...s.knowledge.defect, median: 0.1 };
    const u = unitEconomics(s);
    // £60 a sale; 10% come back and are refunded: £54 kept, of which a sixth is VAT.
    expect(u.returns).toBeCloseTo(6, 9);
    expect(u.vat).toBeCloseTo(9, 9);
    expect(u.factory).toBe(20);
    expect(u.shipping).toBe(4);
    expect(u.margin).toBeCloseTo(21, 9);
  });

  it('is the margin the business case quotes', () => {
    for (const s of [newGame('snug', 4), prototyped(3), placeOrder(prototyped(5), 500)]) {
      expect(buildBusinessCase(s).unitMargin).toBeCloseTo(unitEconomics(s).margin, 9);
      expect(buildBusinessCase(s).unitCost).toBeCloseTo(factoryCost(s).perUnit, 9);
    }
  });
});

describe('the business case first batch', () => {
  it("budgets the chosen maker's default order at that size's price", () => {
    const base = prototyped(3);
    base.ops.cash = 0;
    // Small batch: the dialog opens on 250 units; overseas on 5,000 (it takes no fewer than 2,500).
    for (const [method, units] of [
      ['smallBatch', 250],
      ['overseas', 5_000],
    ] as const) {
      const s = chooseMethod(base, method);
      const c = buildBusinessCase(s);
      expect(c.firstBatch.units).toBe(units);
      expect(c.firstBatch.cost).toBeCloseTo(
        units * unitCostFor(units, s.knowledge.unitCost.median),
        6,
      );
      expect(c.cashNeed).toBeGreaterThanOrEqual(Math.round(c.firstBatch.cost));
    }
  });

  it('is nothing once a batch has been ordered', () => {
    expect(buildBusinessCase(placeOrder(prototyped(5), 500)).firstBatch.cost).toBe(0);
  });
});

describe('factory deliveries', () => {
  it('are reported for the month they arrived in, the month the order said', () => {
    // Seed 2: no customs hold delays this shipment.
    const ordered = placeOrder(prototyped(2), 500);
    const due = ordered.ops.orders[0]?.arrivesMonth ?? 0;
    expect(ordered.feed[0]?.text).toContain(`Arriving in month ${due}`);
    const arrived = advance(ordered, due - ordered.ops.month + 1);
    const note = arrived.feed.find((f) => f.text.includes('arrived from the factory'));
    expect(note?.text).toContain(`in month ${due}`);
  });
});
