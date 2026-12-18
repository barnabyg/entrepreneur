import { describe, expect, it } from 'vitest';
import {
  autoReorderBuffer,
  monthsOfCover,
  salesRate,
  setAutoReorder,
  stockOutlook,
  stockRunsShort,
} from './autoReorder';
import { careful } from './bots';
import { endMonth, newGame } from './game';
import { OVERHEAD_SELLING } from './economics';
import { leadTime, orderSizes } from './manufacturing';
import type { GameState, HistoryPoint } from './state';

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

/** A shop in month 10 that has sold `monthly` units in each of the last three months. */
function shop(stock: number, monthly: number, orders: [qty: number, month: number][] = []) {
  const s: GameState = newGame('sprig', 1);
  s.ops.month = 10;
  s.stats.launchMonth = 5;
  s.stats.unitsOrdered = 1_000;
  s.ops.stock = stock;
  s.history = [point(7, monthly), point(8, monthly), point(9, monthly)];
  s.ops.orders = orders.map(([qty, arrivesMonth]) => ({
    qty,
    unitCost: 5,
    arrivesMonth,
    balanceDue: 0,
  }));
  return s;
}

describe('monthsOfCover', () => {
  it('counts stock and orders on the way against recent monthly sales', () => {
    expect(monthsOfCover(shop(300, 200))).toBe(1.5);
    expect(monthsOfCover(shop(300, 200, [[500, 12]]))).toBe(4);
  });

  it('is unlimited with stock but no sales, and nothing with no stock and nothing on order', () => {
    expect(monthsOfCover(shop(300, 0))).toBe(Infinity);
    expect(monthsOfCover(shop(0, 0, [[500, 12]]))).toBe(Infinity);
    expect(monthsOfCover(shop(0, 0))).toBe(0);
    expect(monthsOfCover(shop(0, 200))).toBe(0);
  });
});

describe('salesRate', () => {
  it('averages only the months since launch, so pre-launch months do not dilute it', () => {
    const s = shop(600, 0);
    s.stats.launchMonth = 9;
    s.history = [point(7, 0), point(8, 0), point(9, 600)];
    expect(salesRate(s)).toBe(600);
    expect(monthsOfCover(s)).toBe(1);
  });

  it('uses the last three months once more have been played since launch', () => {
    const s = shop(0, 0);
    s.history = [point(6, 900), point(7, 300), point(8, 300), point(9, 300)];
    expect(salesRate(s)).toBe(300);
  });

  it('skips months with nothing on the shelf, which sold nothing for want of stock', () => {
    const s = shop(0, 0);
    s.ops.month = 12;
    s.history = [point(7, 200), point(8, 200), point(9, 200), point(10, 0), point(11, 0)];
    expect(salesRate(s)).toBe(200);
  });

  it('counts a month with stock on the shelf that sold nothing', () => {
    const s = shop(0, 0);
    s.history = [point(7, 300), point(8, 300), { ...point(9, 0), stock: 50 }];
    expect(salesRate(s)).toBe(200);
  });

  it('is zero before launch', () => {
    const s = shop(0, 0);
    s.stats.launchMonth = null;
    s.history = [point(9, 50)];
    expect(salesRate(s)).toBe(0);
  });
});

describe('stockOutlook', () => {
  it('is null before any stock is ordered', () => {
    expect(stockOutlook(newGame('sprig', 1))).toBeNull();
  });

  it('gives shelf units, the cover and the month the shelf runs dry', () => {
    const o = stockOutlook(shop(300, 200));
    expect(o).toMatchObject({ shelf: 300, onOrder: [], cover: 1.5, monthlySales: 200 });
    // 200 sell in month 10, the last 100 in month 11.
    expect(o?.stockoutMonth).toBe(11);
  });

  it('lists orders on the way by arrival month and counts them towards the stockout', () => {
    const o = stockOutlook(
      shop(300, 200, [
        [400, 13],
        [500, 11],
      ]),
    );
    expect(o?.onOrder).toEqual([
      { qty: 500, month: 11 },
      { qty: 400, month: 13 },
    ]);
    // 1,200 units at 200 a month, all arrived in time: they last six months, months 10 to 15.
    expect(o?.stockoutMonth).toBe(15);
    expect(o?.gapBeforeDelivery).toBe(false);
  });

  it('marks a stockout that comes before the next delivery', () => {
    const o = stockOutlook(shop(100, 200, [[1_000, 13]]));
    expect(o?.stockoutMonth).toBe(10);
    expect(o?.gapBeforeDelivery).toBe(true);
  });

  it('has no stockout month with no sales yet', () => {
    const o = stockOutlook(shop(300, 0));
    expect(o?.cover).toBe(Infinity);
    expect(o?.stockoutMonth).toBeNull();
  });

  it('runs out this month with an empty shelf and nothing on order', () => {
    const o = stockOutlook(shop(0, 200));
    expect(o?.cover).toBe(0);
    expect(o?.stockoutMonth).toBe(10);
    expect(o?.outOfStock).toBe(true);
  });

  it('is out of stock, not covered for months, with an empty shelf after months of selling', () => {
    for (const orders of [[], [[1_000, 14]]] as [number, number][][]) {
      const s = shop(0, 200, orders);
      s.ops.month = 12;
      s.history = [point(7, 200), point(8, 200), point(9, 200), point(10, 0), point(11, 0)];
      const o = stockOutlook(s);
      expect(o).toMatchObject({ monthlySales: 200, cover: 0, stockoutMonth: 12 });
      expect(o?.outOfStock).toBe(true);
    }
  });

  it('covers only the shelf when it runs dry before the next delivery', () => {
    const o = stockOutlook(shop(100, 200, [[1_000, 13]]));
    expect(o?.cover).toBe(0.5);
    expect(o?.outOfStock).toBe(false);
  });

  it('is not out of stock with an empty shelf and a delivery landing this month', () => {
    const o = stockOutlook(shop(0, 200, [[1_000, 10]]));
    expect(o?.outOfStock).toBe(false);
    expect(o?.cover).toBe(5);
  });
});

describe('stockRunsShort', () => {
  it('warns when cover is under lead time plus a month and auto-reorder will not order', () => {
    const lead = leadTime(shop(0, 200));
    const low = shop(200 * lead, 200);
    expect(stockRunsShort(low)).toBe(true);
    expect(stockRunsShort(shop(200 * (lead + 2), 200))).toBe(false);
  });

  it('stays quiet when the standing order will place the batch this month', () => {
    let s = newGame('sprig', 3);
    while (s.status === 'playing' && s.ops.month < 18) s = endMonth(careful(s)).state;
    s = careful(s);
    s.ops.orders = [];
    s.ops.stock = Math.floor(salesRate(s) * leadTime(s));
    s.ops.cash = 1_000_000;
    s.growth.autoReorder = null;
    expect(stockRunsShort(s)).toBe(true);
    s = setAutoReorder(s, { qty: orderSizes(s)[0] ?? 0, belowMonths: leadTime(s) + 1 });
    expect(stockRunsShort(s)).toBe(false);
  });
});

describe('autoReorderBuffer', () => {
  const monthCost = (s: GameState) => OVERHEAD_SELLING + s.ops.payroll;

  it('keeps one month of running costs when the shelf lasts until the batch lands', () => {
    const s = shop(10_000, 200);
    expect(autoReorderBuffer(s)).toBe(monthCost(s));
  });

  it('keeps running costs for every month the shelf is empty before the batch lands', () => {
    const s = shop(0, 200);
    const lead = leadTime(s);
    expect(autoReorderBuffer(s)).toBe(monthCost(s) * (1 + lead));
  });

  it('counts only the months the stock on the shelf does not cover', () => {
    const s = shop(200, 200);
    const lead = leadTime(s);
    expect(autoReorderBuffer(s)).toBe(monthCost(s) * (1 + Math.max(0, lead - 1)));
  });
});
