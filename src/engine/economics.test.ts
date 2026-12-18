import { describe, expect, it } from 'vitest';
import { expectedDemand, expectedSales, sellableStock, simulateMonth, type Ops } from './economics';
import { newGame } from './game';
import type { GameState } from './state';

function selling(stock: number, edit: (ops: Ops) => void = () => undefined): GameState {
  const s = newGame('lumo', 1);
  s.ops.price = Math.round(s.world.wtp * 0.9);
  s.ops.adBudget = 2000;
  s.ops.stock = stock;
  s.ops.stockValue = stock * 10;
  edit(s.ops);
  return s;
}

describe('expectedSales', () => {
  it('matches expectedDemand when stock is plentiful', () => {
    const s = selling(100_000);
    const sales = expectedSales(s.ops, s.world);
    expect(sales.web).toBeCloseTo(expectedDemand(s.ops, s.world).web);
    expect(sales.stock).toBe(100_000);
  });

  it('caps sales at the stock that can go out, like the month does', () => {
    const s = selling(150, (ops) => {
      ops.retailActive = true;
    });
    const demand = expectedDemand(s.ops, s.world);
    expect(demand.web).toBeGreaterThan(150);
    const sales = expectedSales(s.ops, s.world);
    expect(sales.web).toBe(150);
    expect(sales.retail).toBe(0);
    const month = simulateMonth(structuredClone(s.ops), s.world, 0, 0);
    expect(month.unitsWeb).toBe(150);
  });

  it('counts stock arriving this month and ships backers first', () => {
    const s = selling(100, (ops) => {
      ops.owedUnits = 60;
      ops.orders = [
        { qty: 500, unitCost: 10, arrivesMonth: ops.month, balanceDue: 0 },
        { qty: 1000, unitCost: 10, arrivesMonth: ops.month + 1, balanceDue: 0 },
      ];
    });
    expect(sellableStock(s.ops)).toBe(540);
  });

  it('pauses ads when there is nothing to sell', () => {
    const s = selling(0);
    const sales = expectedSales(s.ops, s.world);
    expect(sales.demand.adBuyers).toBe(0);
    expect(sales.web).toBe(0);
  });
});
