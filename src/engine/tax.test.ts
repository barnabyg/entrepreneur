import { describe, expect, it } from 'vitest';
import { scheduledBills } from './bills';
import { quitDayJob } from './funding';
import { blockingEvents, buyResearch, endMonth, newGame, respond } from './game';
import { gbp } from './format';
import { analyse } from './postmortem';
import { resolveStatus } from './status';
import type { GameEvent, GameState } from './state';
import {
  assessYear,
  PLAN_INTEREST,
  PLAN_MONTHS,
  taxCalendar,
  taxSettled,
  type ProfitBill,
} from './tax';

function advance(s: GameState, months: number): { state: GameState; events: GameEvent[] } {
  let state = s;
  const events: GameEvent[] = [];
  for (let i = 0; i < months; i++) {
    const r = endMonth(state);
    state = r.state;
    events.push(...r.report.events);
  }
  return { state, events };
}

/** A full-time founder already selling a big, cheap, flawless stock into a huge market. */
function selling(seed: number, cash = 1_000_000): GameState {
  const s = structuredClone(quitDayJob(newGame('sprig', seed)));
  s.world.market = 800_000;
  s.world.defect = 0;
  s.ops.price = Math.round(s.world.wtp);
  s.ops.stock = 150_000;
  s.ops.stockValue = 150_000 * s.world.unitCost;
  s.ops.storagePerUnit = 0;
  s.ops.cash = cash;
  s.stats.launchMonth = 1;
  // Profit tax on its own: this company never registers for VAT (see vat.test.ts).
  s.tax.vat.registeredMonth = 999;
  return s;
}

const profitBill = (s: GameState, year: number) =>
  s.tax.bills.find((b): b is ProfitBill => b.kind === 'profit' && b.period === year);

const yearProfit = (s: GameState, year: number) =>
  s.tax.monthly.slice((year - 1) * 12, year * 12).reduce((a, b) => a + b, 0);

describe('profit tax', () => {
  it('counts stock as a cost when sold, and one-off spend when spent', () => {
    const base = buyResearch(selling(3), 'desk');
    const s = structuredClone(base);
    s.ops.orders.push({ qty: 5000, unitCost: 10, arrivesMonth: 1, balanceDue: 25_000 });
    s.ops.cash -= 25_000;
    s.ledger.deposits += 25_000;
    const { state, report } = endMonth(s);
    expect(report.core.balancePaid).toBe(25_000);
    expect(report.core.cogs).toBeGreaterThan(0);
    // Buying stock (deposit and balance) is not a cost; research is.
    expect(state.tax.monthly[0]).toBeCloseTo(report.core.operatingProfit - 500, 6);
  });

  it('bills a profitable year 1 in month 21, with half of next year in advance', () => {
    const { state } = advance(selling(5), 12);
    const profit = yearProfit(state, 1);
    expect(profit).toBeGreaterThan(0);
    const bill = profitBill(state, 1);
    expect(bill?.dueMonth).toBe(21);
    expect(bill?.amount).toBeCloseTo(profit * 0.25 * 1.5, 6);
    expect(bill?.breakdown.onAccountDue).toBeCloseTo(profit * 0.25 * 0.5, 6);
    // The payment on account is credited against year 2's bill, which has no second one.
    const { state: later } = advance(state, 12);
    const year2 = profitBill(later, 2);
    expect(year2?.breakdown.credit).toBeCloseTo(profit * 0.25 * 0.5, 6);
    expect(year2?.breakdown.onAccountDue).toBe(0);
    expect(year2?.amount).toBeCloseTo(yearProfit(later, 2) * 0.25 - profit * 0.125, 6);
  });

  it('lets earlier losses cut at most half of a profitable year', () => {
    const a = assessYear(10_000, { losses: 50_000, onAccount: 0, owedBefore: true });
    expect(a.lossesUsed).toBe(5_000);
    expect(a.tax).toBe(1_250);
    expect(a.amount).toBe(1_250);
  });

  it('says how much of the losses is left when the half-profit cap bites', () => {
    const a = assessYear(10_000, { losses: 50_000, onAccount: 0, owedBefore: true });
    expect(a.lossesLeft).toBe(45_000);

    const s = structuredClone(selling(5));
    s.tax.losses = 2_000_000; // far more than half of any year's profit here
    const { state } = advance(s, 12);
    const bill = profitBill(state, 1);
    const used = bill?.breakdown.lossesUsed ?? 0;
    const left = 2_000_000 - used;
    expect(bill?.breakdown.lossesLeft).toBeCloseTo(left, 6);
    // The year-end news, the bill and the end screen quote the same two figures.
    const news = state.feed.find((f) => f.text.startsWith('Year 1 closed'))?.text ?? '';
    expect(news).toContain(gbp(used));
    expect(news).toContain(gbp(left));
    const lesson = analyse({ ...state, status: 'won' }).lessons.find(
      (l) => l.title === 'of tax saved by early losses',
    );
    expect(lesson?.big).toBe(gbp(used * 0.25));
    expect(lesson?.body).toContain(gbp(used));
    expect(lesson?.body).not.toContain(gbp(2_000_000));
  });

  it('carries losses forward to reduce later bills', () => {
    // A pre-launch year on the day job: a loss, no bill.
    const { state: year1 } = advance(newGame('sprig', 8), 12);
    const loss = -yearProfit(year1, 1);
    expect(loss).toBeGreaterThan(0);
    expect(year1.tax.bills).toEqual([]);
    expect(year1.tax.losses).toBeCloseTo(loss, 6);

    const s = structuredClone(year1);
    const fresh = selling(5);
    s.funding = fresh.funding;
    s.world = fresh.world;
    s.ops = { ...fresh.ops, month: 13 };
    s.stats.launchMonth = 13;
    s.tax.vat = fresh.tax.vat;
    const { state } = advance(s, 12);
    const bill = profitBill(state, 2);
    const profit = yearProfit(state, 2);
    // Earlier losses cut at most half of a year's profit, so a profitable year always pays.
    const used = Math.min(loss, profit / 2);
    expect(bill?.breakdown.lossesUsed).toBeCloseTo(used, 6);
    expect(bill?.breakdown.tax).toBeCloseTo((profit - used) * 0.25, 6);
    expect(state.tax.losses).toBeCloseTo(loss - used, 6);
    expect(analyse({ ...state, status: 'won' }).lessons.map((l) => l.title)).toContain(
      'of tax saved by early losses',
    );
  });

  it('pins no estimate on the calendar while no tax is expected', () => {
    const s = newGame('sprig', 1);
    expect(taxCalendar(s).filter((e) => e.estimated && e.amount <= 0)).toEqual([]);
    expect(taxCalendar(advance(s, 5).state)).toEqual([]);
  });

  it('shows an estimate that firms up, and its cliff in the scheduled bills', () => {
    const a = advance(selling(5), 4).state;
    const b = advance(a, 4).state;
    const estimate = (s: GameState) => taxCalendar(s).find((e) => e.month === 21);
    expect(estimate(a)?.estimated).toBe(true);
    expect(estimate(a)?.amount).toBeGreaterThan(0);
    expect(estimate(b)?.amount).not.toBeCloseTo(estimate(a)?.amount ?? 0, 0);
    const cliff = scheduledBills(b).find((x) => x.kind === 'tax');
    expect(cliff).toMatchObject({ month: 21, estimated: true, simulated: false });

    const closed = advance(b, 4).state;
    expect(estimate(closed)?.estimated).toBe(false);
    expect(estimate(closed)?.amount).toBeCloseTo(closed.tax.bills[0]?.amount ?? 0, 6);
  });

  it('warns three months before and pops up one month before the bill', () => {
    const { state, events } = advance(selling(5), 20);
    const warning = events.find((e) => e.kind === 'taxWarning');
    const popup = events.find((e) => e.kind === 'taxDue');
    expect(warning).toMatchObject({ month: 18, tier: 'toast' });
    expect(popup).toMatchObject({ month: 20, tier: 'modal', character: 'tax' });
    expect(blockingEvents(state).some((e) => e.kind === 'taxDue')).toBe(true);

    const before = state.ops.cash;
    const r = endMonth(state);
    const amount = state.tax.bills[0]?.amount ?? 0;
    expect(r.state.tax.bills[0]?.status).toBe('paid');
    // Surviving a big bill is a moment: a full pop-up, counted in the pop-up budget.
    const paid = r.report.events.find((e) => e.kind === 'taxPaid');
    expect(paid).toMatchObject({ tier: 'modal', tone: 'good' });
    expect(paid?.data.amount).toBeCloseTo(amount, 6);
    expect(blockingEvents(r.state).some((e) => e.kind === 'taxPaid')).toBe(true);
    expect(before + r.report.core.cashFlow - amount).toBeCloseTo(r.state.ops.cash, 6);
  });

  it('offers a payment plan once, and missing it ends the run with tax to blame', () => {
    const { state } = advance(selling(5), 20);
    const amount = state.tax.bills[0]?.amount ?? 0;
    expect(amount).toBeGreaterThan(20_000);
    const broke = structuredClone(state);
    broke.ops.cash = amount / 2;
    broke.ops.stock = 0; // Nothing left to sell.
    broke.ops.stockValue = 0;
    const r = endMonth(broke);
    expect(r.state.status).toBe('playing');
    const offer = r.report.events.find((e) => e.kind === 'taxPlan');
    expect(offer?.tier).toBe('modal');
    expect(offer?.choices.map((c) => c.id)).toEqual(['accept', 'decline']);
    // Nothing is decided until the founder answers.
    expect(r.state.tax.plan).toBeNull();
    const accepted = respond(r.state, offer?.id ?? 0, 'accept');
    expect(accepted.tax.plan?.months).toEqual([22, 23, 24]);
    expect(accepted.tax.plan?.instalment).toBeCloseTo(
      (amount * (1 + PLAN_INTEREST)) / PLAN_MONTHS,
      6,
    );

    const poor = structuredClone(accepted);
    poor.ops.cash = 6_000;
    const missed = endMonth(poor).state;
    expect(missed.ops.cash).toBeGreaterThan(0);
    expect(missed.status).toBe('lost');
    expect(missed.tax.failed?.period).toBe(1);
    const pm = analyse(missed);
    expect(pm.headline).toMatch(/tax/);
    expect(pm.lessons[0]?.title).toBe('tax bill you could not pay');
  });

  it('declining the plan makes the bill due at once, and unpaid it ends the run', () => {
    const { state } = advance(selling(5), 20);
    const amount = state.tax.bills[0]?.amount ?? 0;
    const short = structuredClone(state);
    short.ops.cash = amount / 2;
    short.ops.stock = 0;
    short.ops.stockValue = 0;
    const r = endMonth(short);
    const offer = r.report.events.find((e) => e.kind === 'taxPlan');
    const declined = respond(r.state, offer?.id ?? 0, 'decline');
    expect(declined.tax.plan).toBeNull();
    expect(declined.status).toBe('lost');
    expect(declined.tax.failed?.period).toBe(1);

    // With the cash found in the meantime, declining simply pays the bill.
    const found = structuredClone(r.state);
    found.ops.cash = amount * 2;
    const paid = respond(found, offer?.id ?? 0, 'decline');
    expect(paid.status).toBe('playing');
    expect(paid.ops.cash).toBeCloseTo(amount, 6);
    expect(paid.tax.bills[0]?.status).toBe('paid');
  });

  it('pays the plan off in instalments', () => {
    const { state } = advance(selling(5), 20);
    const amount = state.tax.bills[0]?.amount ?? 0;
    const short = structuredClone(state);
    short.ops.cash = amount / 2;
    short.ops.stock = 0;
    short.ops.stockValue = 0;
    const r = endMonth(short);
    const offer = r.report.events.find((e) => e.kind === 'taxPlan');
    let s = respond(r.state, offer?.id ?? 0, 'accept');
    expect(s.tax.plan).not.toBeNull();
    s = structuredClone(s);
    s.ops.cash = 1_000_000;
    s = advance(s, PLAN_MONTHS).state;
    expect(s.tax.plan).toBeNull();
    expect(s.tax.bills[0]?.status).toBe('paid');
    expect(s.status).toBe('playing');
  });
});

describe('winning needs year 2 tax paid', () => {
  it('is lost at month 36 while the year 2 bill is unpaid', () => {
    const { state } = advance(selling(5), 24);
    const s = structuredClone(state);
    s.ops.month = 37;
    expect(taxSettled(s, 2)).toBe(false);
    expect(resolveStatus(s)).toBe('lost');
    const bill = s.tax.bills.find((b) => b.period === 2);
    if (bill) bill.status = 'paid';
    expect(resolveStatus(s)).toBe('won');
  });

  it('counts a year with nothing owed as settled', () => {
    const s = advance(newGame('sprig', 8), 24).state;
    expect(s.tax.bills).toEqual([]);
    expect(taxSettled(s, 2)).toBe(true);
  });
});
