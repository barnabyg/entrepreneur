import { describe, expect, it } from 'vitest';
import { stockOutlook } from '../engine/autoReorder';
import { newGame } from '../engine/game';
import type { GameState, HistoryPoint } from '../engine/state';
import { coverText, stockLines } from './format';

const point = (month: number, unitsSold: number): HistoryPoint => ({
  month,
  cash: 0,
  revenue: 0,
  operatingProfit: 0,
  recurringCashFlow: 0,
  unitsSold,
  unitsWeb: unitsSold,
  unitsRetail: 0,
  stock: 0,
  luck: null,
});

/** Month 14: sold 200 a month from months 7 to 11, then the shelf ran dry. */
function soldOut(orders: [qty: number, month: number][] = []) {
  const s: GameState = newGame('sprig', 1);
  s.ops.month = 14;
  s.stats.launchMonth = 7;
  s.stats.unitsOrdered = 1_000;
  s.ops.stock = 0;
  s.history = [7, 8, 9, 10, 11].map((m) => point(m, 200)).concat([point(12, 0), point(13, 0)]);
  s.ops.orders = orders.map(([qty, arrivesMonth]) => ({
    qty,
    unitCost: 5,
    arrivesMonth,
    balanceDue: 0,
  }));
  const o = stockOutlook(s);
  if (!o) throw new Error('expected a stock outlook');
  return o;
}

describe('coverText and stockLines with an empty shelf after months of selling', () => {
  it('reads out of stock, not 24+ months, with or without an order on the way', () => {
    expect(coverText(soldOut())).toBe('out of stock');
    expect(coverText(soldOut([[5_000, 16]]))).toBe('out of stock');
  });

  it('keeps the sales rate in the tooltip instead of saying there are no sales yet', () => {
    const lines = stockLines(soldOut([[5_000, 16]]), 14);
    expect(lines).toContain('Selling about 200 a month');
    expect(lines).toContain('Out of stock now');
    expect(lines).not.toContain('No sales yet to measure cover by');
  });
});
