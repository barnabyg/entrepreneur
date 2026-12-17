import { describe, expect, it } from 'vitest';
import { careful, reckless, type Strategy } from './bots';
import { cashMonth } from './cashflow';
import { buyResearch, endMonth, newGame, STARTING_CASH } from './game';
import type { GameState } from './state';

function run(strategy: Strategy, productId: string, seed: number): GameState {
  let s = newGame(productId, seed);
  while (s.status === 'playing') s = endMonth(strategy(s)).state;
  return s;
}

describe('monthly cash breakdown', () => {
  it('names every pound of the first month', () => {
    const s = endMonth(buyResearch(newGame('sprig', 1), 'desk')).state;
    const month = cashMonth(s, 1);
    expect(month?.opening).toBe(STARTING_CASH);
    // Desk research £500, running costs £3,000, day job +£1,300; nothing else moved.
    expect(month?.lines).toEqual([
      { category: 'dayJob', amount: 1_300 },
      { category: 'overhead', amount: -3_000 },
      { category: 'research', amount: -500 },
    ]);
    expect(month?.closing).toBe(STARTING_CASH - 2_200);
    expect(s.ops.cash).toBe(STARTING_CASH - 2_200);
  });

  it('adds up to the closing cash in every month of whole runs, with nothing unnamed', () => {
    for (const productId of ['sprig', 'lumo', 'snug']) {
      for (const [strategy, seeds] of [
        [careful, [1, 2, 3, 4, 5, 6]],
        [reckless, [1, 2, 3]],
      ] as const) {
        for (const seed of seeds) {
          const s = run(strategy, productId, seed);
          const months = s.cashbook.months;
          expect(months.map((m) => m.month)).toEqual(s.history.map((h) => h.month));
          let opening = STARTING_CASH;
          for (const m of months) {
            const where = `${productId} seed ${seed} month ${m.month}`;
            expect(m.opening, where).toBeCloseTo(opening, 6);
            const sum = m.lines.reduce((a, l) => a + l.amount, 0);
            expect(m.opening + sum, where).toBeCloseTo(m.closing, 6);
            expect(m.closing, where).toBeCloseTo(s.history[m.month - 1]?.cash ?? NaN, 6);
            expect(
              m.lines.map((l) => l.category),
              where,
            ).not.toContain('other');
            opening = m.closing;
          }
        }
      }
    }
  });

  it('records the big flows of careful runs: stock, sales, ads, funding and tax', () => {
    const seen = new Set(
      [1, 2, 3, 4, 5, 6].flatMap((seed) =>
        run(careful, 'sprig', seed).cashbook.months.flatMap((m) => m.lines.map((l) => l.category)),
      ),
    );
    for (const category of [
      'sales',
      'stockDeposit',
      'stockBalance',
      'ads',
      'grant',
      'vat',
      'profitTax',
    ]) {
      expect(seen, category).toContain(category);
    }
  });
});
