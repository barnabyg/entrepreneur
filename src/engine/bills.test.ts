import { describe, expect, it } from 'vitest';
import { chooseMaterial } from './design';
import { scheduledBills, type ScheduledBill } from './bills';
import { forecastCash, outOfCashMonth } from './forecast';
import { quitDayJob } from './funding';
import { chooseMethod, commissionTooling, leadTime } from './manufacturing';
import { buildPrototype, endMonth, newGame, orderQuote, placeOrder } from './game';
import type { GameState } from './state';

function advance(s: GameState, months: number): GameState {
  let state = s;
  for (let i = 0; i < months; i++) state = endMonth(state).state;
  return state;
}

/** A full-time founder at month 5 with a finished prototype, a mould and £60,000, ready to order. */
function readyToOrder(seed: number): GameState {
  const start = chooseMethod(
    chooseMaterial(quitDayJob(newGame('sprig', seed)), 'glass'),
    'injection',
  );
  const funded = { ...start, ops: { ...start.ops, cash: 60_000 } };
  const s = advance(commissionTooling(advance(buildPrototype(funded), 2)), 2);
  expect(s.prototype.status).toBe('done');
  expect(s.design.tooling.status).toBe('done');
  return { ...s, ops: { ...s.ops, cash: 60_000 } };
}

describe('scheduled bills', () => {
  it('has no bills at the start of a game', () => {
    expect(scheduledBills(newGame('sprig', 1))).toEqual([]);
  });

  it('schedules the order balance for the delivery month', () => {
    const s = placeOrder(readyToOrder(9), 1000);
    const { unitCost, deposit } = orderQuote(readyToOrder(9), 1000);
    expect(scheduledBills(s)).toEqual([
      {
        month: s.ops.month + leadTime(s),
        amount: 1000 * unitCost - deposit,
        kind: 'stock',
        label: 'Stock balance',
        estimated: false,
        simulated: true,
      },
    ]);
  });

  it('schedules each remaining loan repayment', () => {
    const base = newGame('sprig', 2);
    const s = structuredClone(base);
    s.ops.loans.push({
      name: 'Test loan',
      balance: 2_000,
      annualRate: 0,
      monthlyPayment: 700,
      monthsLeft: 3,
      personalGuarantee: false,
    });
    const bills = scheduledBills(s);
    expect(bills.map((b) => [b.month, b.amount, b.kind])).toEqual([
      [1, 700, 'loan'],
      [2, 700, 'loan'],
      [3, 700, 'loan'],
    ]);
  });
});

describe('cash forecast with bills', () => {
  it('subtracts bills the month simulation does not know about, from their month on', () => {
    const s = newGame('lumo', 4);
    const taxBill: ScheduledBill = {
      month: 3,
      amount: 5_000,
      kind: 'tax',
      label: 'Tax bill',
      estimated: true,
      simulated: false,
    };
    const without = forecastCash(s.ops, s.knowledge, s.seed, 5, 60);
    const withBill = forecastCash(s.ops, s.knowledge, s.seed, 5, 60, [taxBill]);
    const drop = withBill.map((p, i) => (without[i]?.p50 ?? 0) - p.p50);
    expect(drop.map((d) => Math.round(d))).toEqual([0, 0, 5_000, 5_000, 5_000]);
  });

  it('does not count bills the simulation already pays twice', () => {
    const s = placeOrder(readyToOrder(9), 1000);
    const plain = forecastCash(s.ops, s.knowledge, s.seed, 4, 40);
    const billed = forecastCash(s.ops, s.knowledge, s.seed, 4, 40, scheduledBills(s));
    expect(billed).toEqual(plain);
  });

  it('is deterministic for the same state and bills', () => {
    const s = placeOrder(readyToOrder(11), 2500);
    const bills = scheduledBills(s);
    expect(forecastCash(s.ops, s.knowledge, s.seed, 8, 40, bills)).toEqual(
      forecastCash(s.ops, s.knowledge, s.seed, 8, 40, bills),
    );
  });
});

describe('out-of-cash month', () => {
  it('is the first month the middle forecast drops below zero', () => {
    const fan = [1, 2, 3, 4].map((month, i) => ({
      month,
      p5: [10, -5, -20, -30][i] ?? 0,
      p25: [20, 5, -10, -20][i] ?? 0,
      p50: [30, 10, -1, -10][i] ?? 0,
      p75: [40, 20, 5, 0][i] ?? 0,
      p95: [50, 30, 15, 10][i] ?? 0,
    }));
    expect(outOfCashMonth(fan)).toBe(3);
    expect(outOfCashMonth(fan.slice(0, 2))).toBeNull();
  });

  it('comes sooner after a big order whose balance falls due', () => {
    const s = readyToOrder(9);
    const idle = outOfCashMonth(forecastCash(s.ops, s.knowledge, s.seed, 24, 60));
    const big = placeOrder(s, 10_000);
    expect(big.ops.orders).toHaveLength(1);
    const ordered = outOfCashMonth(
      forecastCash(big.ops, big.knowledge, big.seed, 24, 60, scheduledBills(big)),
    );
    expect(ordered).not.toBeNull();
    expect(ordered ?? Infinity).toBeLessThan(idle ?? Infinity);
  });
});

describe('cash forecast with Marta minimum ad budget', () => {
  it('charges the floor while there is no stock, until the floor ends', () => {
    const s = newGame('sprig', 21);
    expect(s.ops.stock).toBe(0);
    const floor = { amount: 2_000, untilMonth: s.ops.month + 2 };
    const without = forecastCash(s.ops, s.knowledge, s.seed, 5, 60);
    const withFloor = forecastCash(s.ops, s.knowledge, s.seed, 5, 60, [], floor);
    const drop = withFloor.map((p, i) => Math.round((without[i]?.p50 ?? 0) - p.p50));
    expect(drop).toEqual([2_000, 4_000, 6_000, 6_000, 6_000]);
  });
});
