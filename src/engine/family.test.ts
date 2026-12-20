import { describe, expect, it } from 'vitest';
import { careful, reckless } from './bots';
import { OVERHEAD_PRE_LAUNCH } from './economics';
import {
  askFamily,
  FAMILY_PROFIT_MONTHS,
  FAMILY_REPAY_MONTHS,
  familyForecastInput,
  familyForecastNote,
  familyLoanName,
  familySafeFloor,
  isProfitable,
} from './family';
import { forecastCash } from './forecast';
import { endMonth, newGame, respond } from './game';
import { analyse } from './postmortem';
import type { GameEvent, GameState, HistoryPoint } from './state';
import { upcoming } from './upcoming';

const point = (month: number, operatingProfit: number, stock = 100): HistoryPoint => ({
  month,
  cash: 0,
  revenue: 0,
  operatingProfit,
  recurringCashFlow: 0,
  unitsSold: 0,
  unitsWeb: 0,
  unitsRetail: 0,
  stock,
  luck: null,
});

/** Family money in month 1, then months 1–2 played with these operating profits. The next
 * month played (month 3, pre-launch) loses `OVERHEAD_PRE_LAUNCH` less nothing else. */
function withProfits(profits: number[], cash = 60_000): GameState {
  const s = askFamily(newGame('sprig', 3));
  s.history = profits.map((p, i) => point(i + 1, p));
  s.ops.month = profits.length + 1;
  s.ops.cash = cash;
  s.ops.salary = 0;
  return s;
}

const repayEvent = (s: GameState): GameEvent | undefined =>
  s.inbox.find((e) => e.kind === 'familyRepay');

describe('the profitability rule', () => {
  it('needs positive operating profit averaged over the last three months', () => {
    expect(FAMILY_PROFIT_MONTHS).toBe(3);
    expect(isProfitable([5_000, 5_000])).toBe(false);
    expect(isProfitable([-9_000, 5_000, 5_000])).toBe(true);
    expect(isProfitable([-11_000, 5_000, 5_000])).toBe(false);
    expect(isProfitable([-50_000, 1, 1, 1])).toBe(true);
  });
});

describe('family repayment', () => {
  it('asks for nothing while the company is not yet profitable', () => {
    // (2,000 + 0 − 3,000) / 3 is below zero.
    const { state } = endMonth(withProfits([1_000, 1_000]));
    expect(repayEvent(state)).toBeUndefined();
    expect(state.funding.family?.askedMonth).toBeNull();
  });

  it('asks for it all back the first time the company is profitable', () => {
    const before = withProfits([5_000, 5_000]);
    const { state, report } = endMonth(before);
    expect(report.core.operatingProfit).toBe(-OVERHEAD_PRE_LAUNCH);
    const e = repayEvent(state);
    expect(e?.tier).toBe('modal');
    expect(e?.character).toBe('family');
    expect(e?.body).toContain('would like their £');
    expect(e?.body).toContain("now that you're making money");
    expect(e?.choices.map((c) => c.id)).not.toContain('decline');
    expect(state.funding.family?.askedMonth).toBe(3);
  });

  it('asks only once', () => {
    let { state } = endMonth(withProfits([5_000, 5_000]));
    const e = repayEvent(state);
    state = respond(state, e?.id ?? 0, 'payNow');
    state.history.push(point(4, 50_000));
    ({ state } = endMonth(state));
    expect(repayEvent(state)).toBeUndefined();
  });

  it('takes the lump sum this month when the cash comfortably covers it', () => {
    const { state } = endMonth(withProfits([5_000, 5_000], 80_000));
    const e = repayEvent(state);
    const amount = state.funding.family?.amount ?? 0;
    // Plenty of cash: only the lump sum is offered.
    expect(e?.choices.map((c) => c.id)).toEqual(['payNow']);
    const paid = respond(state, e?.id ?? 0, 'payNow');
    expect(state.ops.cash - paid.ops.cash).toBe(amount);
    expect(paid.funding.family).toMatchObject({ repaid: 'now', repaidMonth: 4 });
    expect(paid.ops.loans).toEqual([]);
    expect(paid.ownership).toBe(1);
  });

  it('offers instalments only when paying it all would leave less than the safe floor', () => {
    const tight = withProfits([5_000, 5_000]);
    const amount = tight.funding.family?.amount ?? 0;
    // After month 3's £3,000 of costs, paying it all would leave just under the floor.
    tight.ops.cash = amount + familySafeFloor() + OVERHEAD_PRE_LAUNCH - 1;
    const e = repayEvent(endMonth(tight).state);
    expect(e?.choices.map((c) => c.id)).toEqual(['payNow', 'instalments']);

    const roomy = withProfits([5_000, 5_000]);
    roomy.ops.cash = amount + familySafeFloor() + OVERHEAD_PRE_LAUNCH;
    expect(repayEvent(endMonth(roomy).state)?.choices.map((c) => c.id)).toEqual(['payNow']);

    // Not enough cash to pay at all: instalments are the only way.
    const short = withProfits([5_000, 5_000]);
    short.ops.cash = amount / 2;
    expect(repayEvent(endMonth(short).state)?.choices.map((c) => c.id)).toEqual(['instalments']);
  });

  it('adds equal instalments to the bills, the forecast and Coming up', () => {
    const s = withProfits([5_000, 5_000], 20_000);
    let { state } = endMonth(s);
    const amount = state.funding.family?.amount ?? 0;
    expect(upcoming(state).some((i) => i.kind === 'loan' && i.label.startsWith('Repay'))).toBe(
      true,
    );
    state = respond(state, repayEvent(state)?.id ?? 0, 'instalments');
    const loan = state.ops.loans.find(
      (l) => l.name === familyLoanName({ who: state.funding.family?.who ?? '' }),
    );
    expect(loan).toMatchObject({ monthsLeft: FAMILY_REPAY_MONTHS, annualRate: 0 });
    expect(loan?.monthlyPayment).toBe(Math.ceil(amount / FAMILY_REPAY_MONTHS));
    expect(upcoming(state).find((i) => i.kind === 'loan')?.label).toMatch(
      /^Repaying .*: last repayment$/,
    );
    const { report } = endMonth(state);
    expect(report.core.loanPayments).toBe(loan?.monthlyPayment);
  });

  it('fails the run when an instalment cannot be paid, and says whose money it was', () => {
    let { state } = endMonth(withProfits([5_000, 5_000], 8_000));
    state = respond(state, repayEvent(state)?.id ?? 0, 'instalments');
    state.ops.cash = 1_000;
    ({ state } = endMonth(state));
    expect(state.status).toBe('lost');
    const lessons = analyse(state).lessons;
    const savings = lessons.find((l) => l.title.includes('savings'));
    expect(savings?.title).toContain(state.funding.family?.whose ?? '?');
    expect(savings?.body).toMatch(/instalments was still owed/);
  });

  it('the post-mortem notes a cash crunch after the repayment, with amount and month', () => {
    const tight = withProfits([5_000, 5_000]);
    const amount = tight.funding.family?.amount ?? 0;
    tight.ops.cash = amount + 2_000 + OVERHEAD_PRE_LAUNCH;
    let { state } = endMonth(tight);
    state = respond(state, repayEvent(state)?.id ?? 0, 'payNow');
    state.status = 'won';
    const lesson = analyse(state).lessons.find((l) => l.title.startsWith('repaid to'));
    expect(lesson?.title).toBe(`repaid to ${state.funding.family?.who} in month 4`);
    expect(lesson?.big).toBe(`£${amount.toLocaleString('en-GB')}`);
    expect(lesson?.body).toContain('£2,000 in the bank');
  });
});

describe('family money in the forecast', () => {
  it('notes the sum due once profitable while it is owed', () => {
    const s = askFamily(newGame('sprig', 3));
    expect(familyForecastNote(s)).toMatch(/due back to .* once the company is profitable/);
    expect(familyForecastNote(newGame('sprig', 3))).toBeNull();
  });

  it('pays the lump sum on paths that turn profitable', () => {
    const s = withProfits([5_000, 5_000]);
    const amount = s.funding.family?.amount ?? 0;
    const plain = forecastCash(s.ops, s.knowledge, s.seed, 3, 20);
    const owed = forecastCash(s.ops, s.knowledge, s.seed, 3, 20, [], null, familyForecastInput(s));
    // Month 3 turns the average positive, so month 4 pays it back on every path.
    expect(owed[0]?.p50).toBeCloseTo(plain[0]?.p50 ?? 0, 6);
    expect((plain[1]?.p50 ?? 0) - (owed[1]?.p50 ?? 0)).toBeCloseTo(amount, 6);
  });

  it('leaves paths that never turn profitable alone', () => {
    const s = withProfits([-5_000, -5_000]);
    const plain = forecastCash(s.ops, s.knowledge, s.seed, 3, 20);
    const owed = forecastCash(s.ops, s.knowledge, s.seed, 3, 20, [], null, familyForecastInput(s));
    expect(owed.map((f) => f.p50)).toEqual(plain.map((f) => f.p50));
  });
});

describe('the bots answer the family', () => {
  it('pays at once when it can afford to, otherwise in instalments', () => {
    for (const bot of [careful, reckless]) {
      const rich = endMonth(withProfits([5_000, 5_000], 80_000)).state;
      expect(bot(rich).funding.family?.repaid).toBe('now');
      const poor = endMonth(withProfits([5_000, 5_000], 9_000)).state;
      expect(bot(poor).funding.family?.repaid).toBe('instalments');
    }
  });
});
