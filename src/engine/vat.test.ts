import { describe, expect, it } from 'vitest';
import { scheduledBills } from './bills';
import { forecastCash } from './forecast';
import { quitDayJob } from './funding';
import { blockingEvents, endMonth, newGame, respond } from './game';
import type { GameEvent, GameState, MonthReport } from './state';
import { taxCalendar } from './tax';
import { readBillEvent } from './taxBill';
import { VAT_RATE, VAT_THRESHOLD } from './vat';

/** A full-time founder already selling plenty of cheap, flawless stock. */
function selling(seed: number, market = 800_000, cash = 1_000_000): GameState {
  const s = structuredClone(quitDayJob(newGame('sprig', seed)));
  s.world.market = market;
  s.world.defect = 0;
  s.ops.price = Math.round(s.world.wtp);
  s.ops.stock = 150_000;
  s.ops.stockValue = 150_000 * s.world.unitCost;
  s.ops.storagePerUnit = 0;
  s.ops.adBudget = 0;
  s.ops.cash = cash;
  s.stats.launchMonth = 1;
  return s;
}

/** Play months, answering any VAT registration with `choice`. */
function advance(
  s: GameState,
  months: number,
  choice = 'absorb',
): { state: GameState; reports: MonthReport[]; events: GameEvent[] } {
  let state = s;
  const reports: MonthReport[] = [];
  for (let i = 0; i < months; i++) {
    for (const e of blockingEvents(state)) {
      state = respond(state, e.id, e.kind === 'vatRegistered' ? choice : 'ok');
    }
    const r = endMonth(state);
    state = r.state;
    reports.push(r.report);
  }
  return { state, reports, events: reports.flatMap((r) => r.events) };
}

const sales = (r: MonthReport) => r.core.revenueWeb - r.core.refunds + r.core.revenueRetail;

describe('VAT registration', () => {
  it('charges no VAT below the threshold and starts the month after crossing it', () => {
    // A small market: sales build up over months until the year's total crosses £85,000.
    const { reports, events } = advance(selling(5, 150_000), 14);
    let total = 0;
    let crossed = -1;
    for (const [i, r] of reports.entries()) {
      if (crossed < 0) expect(r.core.vat).toBe(0);
      total += sales(r);
      if (crossed < 0 && total >= VAT_THRESHOLD) crossed = i;
    }
    expect(crossed).toBeGreaterThan(0);
    expect(crossed).toBeLessThan(13);
    const popup = events.filter((e) => e.kind === 'vatRegistered');
    expect(popup).toHaveLength(1);
    expect(popup[0]).toMatchObject({ month: crossed + 2, tier: 'modal', character: 'tax' });
    const after = reports[crossed + 1];
    expect(after?.core.vat).toBeCloseTo(((after ? sales(after) : 0) * VAT_RATE) / (1 + VAT_RATE));
    // VAT is not profit: a sixth of the takings comes off.
    expect(after?.core.vat).toBeGreaterThan(0);
  });

  it('raising prices keeps the money per sale; absorbing keeps the price', () => {
    const start = selling(5, 150_000);
    const before = advance(start, 14);
    const crossedAt = before.events.find((e) => e.kind === 'vatRegistered')?.month ?? 0;
    const atCrossing = advance(start, crossedAt - 1).state;
    expect(blockingEvents(atCrossing).map((e) => e.kind)).toContain('vatRegistered');
    const event = blockingEvents(atCrossing).find((e) => e.kind === 'vatRegistered');
    const price = atCrossing.ops.price;
    const raised = respond(atCrossing, event?.id ?? 0, 'raise');
    expect(raised.ops.price).toBe(Math.round(price * (1 + VAT_RATE)));
    const absorbed = respond(atCrossing, event?.id ?? 0, 'absorb');
    expect(absorbed.ops.price).toBe(price);
    expect(blockingEvents(absorbed)).toEqual([]);
  });
});

describe('quarterly VAT bills', () => {
  // A big market crosses the threshold in month 1: VAT from month 2.
  const registered = () => advance(selling(5, 3_000_000), 1).state;

  it('bills each quarter the month after it ends, and pays it when due', () => {
    const { state, reports } = advance(registered(), 2);
    // Months 2 and 3 charged VAT; quarter 1 closes at the end of month 3.
    const collected = (reports[0]?.core.vat ?? 0) + (reports[1]?.core.vat ?? 0);
    expect(collected).toBeGreaterThan(0);
    const bill = state.tax.bills.find((b) => b.kind === 'vat');
    expect(bill).toMatchObject({ dueMonth: 4, status: 'due', period: 1 });
    expect(bill?.amount).toBeCloseTo(collected, 6);
    expect(state.ops.vatCollected).toBe(0);
    expect(taxCalendar(state).find((e) => e.id === bill?.id)).toMatchObject({
      month: 4,
      estimated: false,
    });
    expect(scheduledBills(state).find((b) => b.kind === 'vat' && !b.estimated)).toMatchObject({
      month: 4,
      simulated: false,
    });

    const r = endMonth(state);
    expect(r.state.tax.bills.find((b) => b.id === bill?.id)?.status).toBe('paid');
    expect(r.report.events.some((e) => e.kind === 'taxPaid')).toBe(true);
    expect(state.ops.cash + r.report.core.cashFlow - (bill?.amount ?? 0)).toBeCloseTo(
      r.state.ops.cash,
      6,
    );
  });

  it('is read in the month it is due, and says so', () => {
    const { reports } = advance(registered(), 2); // quarter 1 closes at the end of month 3
    const due = reports[1]?.events.find(
      (e) => e.kind === 'taxDue' && readBillEvent(e).kind === 'vat',
    );
    // Read at the start of month 4 and paid at its end.
    expect(due?.month).toBe(4);
    expect(due?.data.dueMonth).toBe(4);
    expect(due?.title).toMatch(/due this month/);
    expect(due?.title).not.toMatch(/next month/);
  });

  it('covers only the months since registration', () => {
    // Registered from month 2: quarter 1's bill is for months 2–3, not 1–3.
    const { state, reports } = advance(registered(), 2);
    expect(state.tax.vat.registeredMonth).toBe(2);
    const due = reports[1]?.events.find(
      (e) => e.kind === 'taxDue' && readBillEvent(e).kind === 'vat',
    );
    expect(due ? readBillEvent(due) : null).toMatchObject({ firstMonth: 2, lastMonth: 3 });
    expect(due?.body).toMatch(/months 2–3/);
  });

  it('gives three months notice of each quarter as an estimated bill', () => {
    const { state, reports } = advance(registered(), 2); // end of month 3: quarter 1 closes
    const notice = reports[1]?.events.find(
      (e) => e.kind === 'taxWarning' && readBillEvent(e).kind === 'vat',
    );
    // Read at the start of month 4: quarter 2's VAT is due in month 7, three months on.
    expect(notice).toMatchObject({ tier: 'toast', character: 'tax' });
    expect(notice?.data.dueMonth).toBe(7);
    expect(notice?.title).toMatch(/about/i);
    expect(taxCalendar(state).find((e) => e.kind === 'vat' && e.estimated)).toMatchObject({
      month: 7,
    });
  });

  it('shows the quarter in progress as an estimate the forecast already pays', () => {
    const s = advance(registered(), 3).state; // month 5, quarter 2 in progress
    const estimate = taxCalendar(s).find((e) => e.kind === 'vat' && e.estimated);
    expect(estimate).toMatchObject({ month: 7 });
    expect(estimate?.amount).toBeGreaterThan(s.ops.vatCollected);
    expect(scheduledBills(s).find((b) => b.kind === 'vat')).toMatchObject({
      month: 7,
      estimated: true,
      simulated: true,
    });
    // The forecast pays collected VAT the month after the quarter ends.
    const unpaid = structuredClone(s.ops);
    unpaid.vatCollected += 20_000;
    const base = forecastCash(s.ops, s.knowledge, s.seed, 4, 40);
    const owing = forecastCash(unpaid, s.knowledge, s.seed, 4, 40);
    expect((base[0]?.p50 ?? 0) - (owing[0]?.p50 ?? 0)).toBeCloseTo(0, 6); // month 5
    expect((base[2]?.p50 ?? 0) - (owing[2]?.p50 ?? 0)).toBeCloseTo(20_000, 6); // month 7
  });

  it('offers the payment plan when the VAT cannot be paid', () => {
    const s = structuredClone(advance(registered(), 2).state);
    const bill = s.tax.bills.find((b) => b.kind === 'vat');
    s.ops.cash = (bill?.amount ?? 0) / 2 + 10_000;
    s.ops.stock = 0;
    s.ops.stockValue = 0;
    const r = endMonth(s);
    const offer = r.report.events.find((e) => e.kind === 'taxPlan');
    expect(r.state.status).toBe('playing');
    const accepted = respond(r.state, offer?.id ?? 0, 'accept');
    expect(accepted.tax.plan?.billId).toBe(bill?.id);
  });
});
