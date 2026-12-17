import { describe, expect, it } from 'vitest';
import { endMonth, MAX_MONTHS, newGame } from './game';
import { companyValue, founderScore } from './score';
import type { GameState, HistoryPoint } from './state';

function advance(s: GameState, months: number): GameState {
  let state = s;
  for (let i = 0; i < months; i++) state = endMonth(state).state;
  return state;
}

function withCash(s: GameState, cash: number): GameState {
  return { ...s, ops: { ...s.ops, cash } };
}

function month(m: number, operatingProfit: number): HistoryPoint {
  return {
    month: m,
    cash: 0,
    revenue: 0,
    operatingProfit,
    recurringCashFlow: 0,
    unitsSold: 0,
    stock: 0,
    luck: null,
  };
}

describe('winning', () => {
  it('is won only at the end of month 36, while still solvent', () => {
    const rich = withCash(newGame('sprig', 11), 1_000_000);
    const almost = advance(rich, MAX_MONTHS - 1);
    expect(almost.status).toBe('playing');
    const done = endMonth(almost).state;
    expect(done.status).toBe('won');
    expect(done.history).toHaveLength(36);
  });

  it('is lost when cash runs out before month 36', () => {
    let s = newGame('sprig', 11);
    while (s.status === 'playing') s = endMonth(s).state;
    expect(s.status).toBe('lost');
    expect(s.history.length).toBeLessThan(36);
  });
});

describe('company value and score', () => {
  it('values a profitable company at four times its trailing annual profit', () => {
    const s = newGame('sprig', 11);
    // Six older loss-making months fall outside the trailing twelve.
    s.history = [
      ...Array.from({ length: 6 }, (_, i) => month(i + 1, -50_000)),
      ...Array.from({ length: 12 }, (_, i) => month(i + 7, 10_000)),
    ];
    expect(companyValue(s)).toBe(480_000);
  });

  it('never values the company below its net assets', () => {
    const s = newGame('sprig', 11);
    s.history = [month(1, -3_000)];
    s.ops.cash = 50_000;
    s.ops.stockValue = 20_000;
    s.ops.receivables = [{ amount: 5_000, dueMonth: 3 }];
    s.ops.loans = [
      {
        name: 'Bank',
        balance: 15_000,
        annualRate: 0.085,
        monthlyPayment: 300,
        monthsLeft: 60,
        personalGuarantee: true,
      },
    ];
    expect(companyValue(s)).toBe(60_000);
  });

  it('is never negative', () => {
    const s = newGame('sprig', 11);
    s.history = [month(1, -3_000)];
    s.ops.cash = -10_000;
    expect(companyValue(s)).toBe(0);
  });

  it("scores the founder's share of the company value", () => {
    const s = newGame('sprig', 11);
    s.history = Array.from({ length: 12 }, (_, i) => month(i + 1, 5_000));
    s.ownership = 0.6;
    expect(founderScore(s)).toBe(144_000);
  });
});
