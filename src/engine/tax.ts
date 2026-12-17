/**
 * Tax: the cash trap that sinks profitable start-ups. Profit tax is assessed on each
 * financial year (accrual profit: stock is a cost only when sold) and billed nine months
 * later. Bills live in `s.tax.bills` whatever their kind, so VAT (#8) can add its own kind
 * and reuse the calendar, warnings, payment and payment plan below.
 */

import { raiseEvent, type EventDef, type EventDraft } from './events';
import type { Lesson } from './postmortem';
import { stream } from './rng';
import { MAX_MONTHS } from './status';
import type { MonthContext } from './systems';
import { addFeed, type GameEvent, type GameState } from './state';
import { initialVat, vatEstimate, type VatState } from './vat';

export const PROFIT_TAX_RATE = 0.25;
export const YEAR_MONTHS = 12;
/** Months after the year end that the bill is due: year 1's bill is due in month 21. */
export const PROFIT_TAX_DELAY = 9;
/** Share of next year's expected tax paid in advance alongside the first bill. */
export const PAYMENT_ON_ACCOUNT = 0.5;
/** A payment plan: the bill plus this surcharge, in equal monthly instalments. */
export const PLAN_INTEREST = 0.06;
export const PLAN_MONTHS = 3;
/** The warning arrives this many months before a bill; the full pop-up one month before. */
export const WARNING_MONTHS = 3;
export const POPUP_MONTHS = 1;

export type TaxKind = 'profit' | 'vat';
export type BillStatus = 'due' | 'paid' | 'plan' | 'missed';

export interface TaxBill {
  id: string;
  kind: TaxKind;
  label: string;
  /** Financial year (profit tax) or period the bill is for. */
  period: number;
  dueMonth: number;
  /** Euros to pay. Negative means a refund of overpaid tax. */
  amount: number;
  status: BillStatus;
  /** How the amount was worked out, for the pop-up and post-mortem. */
  breakdown: Assessment;
  /** VAT bills: the quarter's sales (VAT included) and its months. */
  vat?: { sales: number; firstMonth: number; lastMonth: number };
}

export interface PaymentPlan {
  billId: string;
  instalment: number;
  /** Months in which an instalment is due, earliest first; paid ones are removed. */
  months: number[];
}

export interface TaxState {
  /** Taxable profit of each month played, index month - 1. */
  monthly: number[];
  /** Losses not yet used against profit. */
  losses: number;
  /** Tax paid in advance (payments on account), credited against the next bill. */
  onAccount: number;
  /** True once any year has owed tax: only the first bill carries a payment on account. */
  owedBefore: boolean;
  bills: TaxBill[];
  plan: PaymentPlan | null;
  planOffered: boolean;
  /** The bill (or plan) that could not be paid and ended the run. */
  failed: TaxBill | null;
  /** Total tax paid (profit tax and VAT). */
  paid: number;
  /** VAT registration and the sales that decide it. */
  vat: VatState;
}

export function initialTax(): TaxState {
  return {
    monthly: [],
    losses: 0,
    onAccount: 0,
    owedBefore: false,
    bills: [],
    plan: null,
    planOffered: false,
    failed: null,
    paid: 0,
    vat: initialVat(),
  };
}

export interface Assessment {
  /** Taxable profit for the year (negative: a loss). */
  profit: number;
  /** Earlier losses used to reduce it. */
  lossesUsed: number;
  /** Tax on this year's profit. */
  tax: number;
  /** Payment on account for next year, added to a first bill. */
  onAccountDue: number;
  /** Earlier payments on account credited against this year's tax. */
  credit: number;
  /** What the bill comes to. */
  amount: number;
}

/** Work out a year's profit tax. Pure: the same rule for closing a year and for estimates. */
export function assessYear(
  profit: number,
  tax: Pick<TaxState, 'losses' | 'onAccount' | 'owedBefore'>,
): Assessment {
  const lossesUsed = profit > 0 ? Math.min(tax.losses, profit) : 0;
  const owed = Math.max(0, profit - lossesUsed) * PROFIT_TAX_RATE;
  const onAccountDue = owed > 0 && !tax.owedBefore ? owed * PAYMENT_ON_ACCOUNT : 0;
  const credit = tax.onAccount;
  return {
    profit,
    lossesUsed,
    tax: owed,
    onAccountDue,
    credit,
    amount: owed + onAccountDue - credit,
  };
}

export const yearOf = (month: number) => Math.ceil(month / YEAR_MONTHS);
export const profitTaxDue = (year: number) => year * YEAR_MONTHS + PROFIT_TAX_DELAY;

/** Taxable profit of a month: operating profit less one-off costs and loan interest. */
function taxableProfit(s: GameState, ctx: MonthContext): number {
  return (
    ctx.core.operatingProfit -
    s.ledger.research -
    s.ledger.prototype -
    s.ledger.fees -
    ctx.core.loanInterest
  );
}

function yearProfit(s: GameState, year: number): number {
  return s.tax.monthly
    .slice((year - 1) * YEAR_MONTHS, year * YEAR_MONTHS)
    .reduce((sum, p) => sum + p, 0);
}

export interface CalendarEntry {
  /** Bill id, or `estimate-<year>` for a year still running. */
  id: string;
  kind: TaxKind | 'instalment';
  label: string;
  month: number;
  amount: number;
  /** True while the year is still running, so the amount may change. */
  estimated: boolean;
  status: BillStatus;
  breakdown: Assessment | null;
}

/**
 * The tax calendar: closed bills, plan instalments and an estimate for the year in progress,
 * within the run (up to month 36). Estimates take the profit so far plus the recent monthly
 * rate for the rest of the year, so they firm up as the year goes on.
 */
export function taxCalendar(s: GameState): CalendarEntry[] {
  const entries: CalendarEntry[] = [];
  for (const bill of s.tax.bills) {
    if (bill.dueMonth > MAX_MONTHS || bill.status === 'plan') continue;
    entries.push({ ...bill, month: bill.dueMonth, estimated: false });
  }
  const plan = s.tax.plan;
  if (plan) {
    for (const month of plan.months) {
      entries.push({
        id: `${plan.billId}-plan-${month}`,
        kind: 'instalment',
        label: 'Tax plan instalment',
        month,
        amount: plan.instalment,
        estimated: false,
        status: 'due',
        breakdown: null,
      });
    }
  }
  const year = yearOf(s.ops.month);
  if (profitTaxDue(year) <= MAX_MONTHS && !s.tax.bills.some((b) => b.period === year)) {
    const breakdown = assessYear(projectedProfit(s, year), s.tax);
    entries.push({
      id: `estimate-${year}`,
      kind: 'profit',
      label: `Year ${year} profit tax`,
      month: profitTaxDue(year),
      amount: breakdown.amount,
      estimated: true,
      status: 'due',
      breakdown,
    });
  }
  const vat = vatEstimate(s);
  if (vat && vat.month <= MAX_MONTHS) entries.push(vat);
  return entries.sort((a, b) => a.month - b.month);
}

/** This year's profit so far plus the last three months' average for the months left. */
export function projectedProfit(s: GameState, year: number): number {
  const played = s.tax.monthly.length - (year - 1) * YEAR_MONTHS;
  const recent = s.tax.monthly.slice(-3);
  const rate = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
  return yearProfit(s, year) + rate * (YEAR_MONTHS - Math.max(0, played));
}

/** The next tax payment still to make (estimate or bill), if any. */
export function nextTaxBill(s: GameState): CalendarEntry | null {
  return taxCalendar(s).find((e) => e.month >= s.ops.month && e.amount > 0) ?? null;
}

/** Whether a financial year's profit tax is settled: paid in full, or nothing was owed. */
export function taxSettled(s: GameState, year: number): boolean {
  const bill = s.tax.bills.find((b) => b.id === `profit-${year}`);
  if (!bill) return s.tax.monthly.length >= year * YEAR_MONTHS;
  return bill.status === 'paid';
}

const fmt = (n: number) => `€${Math.round(n).toLocaleString('en-GB')}`;

type BillEventKind = 'taxWarning' | 'taxDue' | 'taxPlan' | 'taxPaid';

/** The event definition for one bill: warnings, the big pop-up, the plan offer, the receipt. */
export function billEvent(kind: BillEventKind, bill: TaxBill): EventDef {
  return {
    kind,
    weight: () => 0,
    create: (s) => ({ ...billEventText(kind, bill, s), data: eventData(bill, s), luck: null }),
  };
}

function billEventText(
  kind: BillEventKind,
  bill: TaxBill,
  s: GameState,
): Omit<EventDraft, 'data' | 'luck'> {
  const base = { character: 'tax' as const, choices: [] };
  switch (kind) {
    case 'taxWarning':
      return {
        ...base,
        title: `${bill.label}: ${fmt(bill.amount)} due in month ${bill.dueMonth}`,
        body: 'Three months to go. Make sure the cash is there when it lands.',
        tone: 'neutral',
        tier: 'toast',
      };
    case 'taxDue': {
      const short = s.ops.cash < bill.amount;
      if (bill.kind === 'vat') {
        return {
          ...base,
          title: `${bill.label}: ${fmt(bill.amount)} due next month`,
          body:
            `The VAT your customers paid in months ${bill.vat?.firstMonth ?? ''}–${bill.vat?.lastMonth ?? ''} is due in month ${bill.dueMonth}. It was never your money.` +
            (short ? ` You have ${fmt(s.ops.cash)}. That is not enough.` : ''),
          tone: short ? 'bad' : 'neutral',
          tier: 'modal',
        };
      }
      return {
        ...base,
        title: `Your tax bill: ${fmt(bill.amount)}`,
        body:
          `Year ${bill.period} profit tax is due next month, in month ${bill.dueMonth}.` +
          (bill.breakdown.onAccountDue > 0
            ? ' As your first bill, it includes half of next year’s tax, paid in advance.'
            : '') +
          (short
            ? ` You have ${fmt(s.ops.cash)}. That is not enough.`
            : ' We do not do surprises. Only deadlines.'),
        tone: short ? 'bad' : 'neutral',
        tier: 'modal',
      };
    }
    case 'taxPlan': {
      const instalment = s.tax.plan?.instalment ?? 0;
      return {
        ...base,
        title: 'A payment plan, once',
        body: `You could not pay the ${fmt(bill.amount)} bill. We will take it in ${PLAN_MONTHS} monthly instalments of ${fmt(instalment)}, interest included. This offer is not repeated. Miss an instalment and the company is wound up.`,
        tone: 'offer',
        tier: 'modal',
      };
    }
    case 'taxPaid':
      return {
        ...base,
        title:
          bill.amount < 0
            ? `Tax refund: ${fmt(-bill.amount)}`
            : `${bill.kind === 'vat' ? 'VAT' : 'Tax'} paid: ${fmt(bill.amount)}`,
        body:
          bill.kind === 'vat'
            ? `${bill.label} is settled with the tax office.`
            : bill.amount >= 0
              ? `Year ${bill.period} is settled with the tax office. You survived it.`
              : `You paid too much in advance for year ${bill.period}. The difference is back in the bank.`,
        tone: 'good',
        tier: 'toast',
      };
  }
}

function eventData(bill: TaxBill, s: GameState): Record<string, number> {
  const b = bill.breakdown;
  const plan = s.tax.plan;
  return {
    amount: bill.amount,
    dueMonth: bill.dueMonth,
    period: bill.period,
    cash: s.ops.cash,
    profit: b.profit,
    lossesUsed: b.lossesUsed,
    tax: b.tax,
    onAccountDue: b.onAccountDue,
    credit: b.credit,
    ...(bill.vat
      ? {
          vat: 1,
          sales: bill.vat.sales,
          vatFrom: bill.vat.firstMonth,
          vatTo: bill.vat.lastMonth,
        }
      : {}),
    ...(plan?.billId === bill.id
      ? { instalment: plan.instalment, firstMonth: plan.months[0] ?? 0, months: plan.months.length }
      : {}),
  };
}

function raise(s: GameState, ctx: MonthContext, kind: BillEventKind, bill: TaxBill): GameEvent {
  const event = raiseEvent(s, billEvent(kind, bill), stream(s.seed, 'tax', ctx.month));
  ctx.events.push(event);
  return event;
}

function pay(s: GameState, amount: number): void {
  s.ops.cash -= amount;
  s.tax.paid += amount;
}

/** Close financial year `year`: assess it, carry losses forward, and issue its bill. */
function closeYear(s: GameState, year: number): void {
  const profit = yearProfit(s, year);
  const a = assessYear(profit, s.tax);
  s.tax.losses += profit < 0 ? -profit : -a.lossesUsed;
  s.tax.onAccount = a.onAccountDue;
  if (a.tax > 0) s.tax.owedBefore = true;
  if (a.amount !== 0) {
    s.tax.bills.push({
      id: `profit-${year}`,
      kind: 'profit',
      label: `Year ${year} profit tax`,
      period: year,
      dueMonth: profitTaxDue(year),
      amount: a.amount,
      status: 'due',
      breakdown: a,
    });
  }
  const due = `month ${profitTaxDue(year)}`;
  if (a.tax > 0) {
    addFeed(
      s,
      `Year ${year} closed with ${fmt(profit)} taxable profit. ${fmt(a.amount)} of tax is due in ${due}.`,
    );
  } else if (profit < 0) {
    addFeed(
      s,
      `Year ${year} closed with a ${fmt(-profit)} loss. No tax, and the loss will cut future tax.`,
    );
  } else {
    addFeed(s, `Year ${year} closed. Earlier losses cover its profit: no tax.`, 'good');
  }
}

/**
 * Month step (after events, while `s.ledger` still holds this month's spend): accrue
 * taxable profit, close the year, pay bills and instalments, offer a plan, raise warnings.
 */
export function stepTax(s: GameState, ctx: MonthContext): void {
  const m = ctx.month;
  s.tax.monthly[m - 1] = taxableProfit(s, ctx);
  if (m % YEAR_MONTHS === 0) closeYear(s, m / YEAR_MONTHS);

  const plan = s.tax.plan;
  if (plan?.months[0] === m) {
    const bill = s.tax.bills.find((b) => b.id === plan.billId);
    if (s.ops.cash >= plan.instalment) {
      pay(s, plan.instalment);
      plan.months.shift();
      addFeed(s, `Tax plan instalment paid: ${fmt(plan.instalment)}.`);
      if (plan.months.length === 0 && bill) {
        bill.status = 'paid';
        s.tax.plan = null;
        addFeed(s, `${bill.label} is paid off.`, 'good');
      }
    } else if (bill) {
      bill.status = 'missed';
      s.tax.failed = bill;
      addFeed(
        s,
        'You missed a tax plan instalment. The tax office is winding up the company.',
        'bad',
      );
    }
  }

  for (const bill of s.tax.bills) {
    if (bill.status !== 'due' || bill.dueMonth !== m) continue;
    if (s.ops.cash >= bill.amount) {
      pay(s, bill.amount);
      bill.status = 'paid';
      raise(s, ctx, 'taxPaid', bill);
    } else if (!s.tax.planOffered) {
      s.tax.planOffered = true;
      bill.status = 'plan';
      const total = bill.amount * (1 + PLAN_INTEREST);
      s.tax.plan = {
        billId: bill.id,
        instalment: total / PLAN_MONTHS,
        months: Array.from({ length: PLAN_MONTHS }, (_, i) => m + 1 + i),
      };
      raise(s, ctx, 'taxPlan', bill);
    } else {
      bill.status = 'missed';
      s.tax.failed = bill;
      addFeed(s, `You could not pay ${fmt(bill.amount)} of tax. The company is wound up.`, 'bad');
    }
  }

  for (const bill of s.tax.bills) {
    if (bill.status !== 'due' || bill.amount <= 0) continue;
    // Raised now, read at the start of next month: three months, then one month, to go.
    if (bill.dueMonth - (m + 1) === WARNING_MONTHS) raise(s, ctx, 'taxWarning', bill);
    if (bill.dueMonth - (m + 1) === POPUP_MONTHS) {
      const busy = ctx.events.filter((e) => e.tier === 'modal').length >= 2;
      const event = raise(s, ctx, 'taxDue', bill);
      // Keep to two full pop-ups a month: demote to a notification when the month is busy.
      if (busy) {
        event.tier = 'toast';
        s.inbox = s.inbox.filter((e) => e.id !== event.id);
      }
    }
  }
}

/** Post-mortem: the tax bill that sank the company, and losses that cut the tax. */
export function taxLessons(s: GameState): Lesson[] {
  const lessons: Lesson[] = [];
  const failed = s.tax.failed;
  if (failed?.kind === 'vat') {
    lessons.push({
      big: fmt(failed.amount),
      title: 'VAT bill you could not pay',
      body: `Your customers paid ${fmt(failed.amount)} of VAT in months ${failed.vat?.firstMonth ?? ''}–${failed.vat?.lastMonth ?? ''}. It sat in your bank account, and you spent it.`,
      lesson: 'VAT is never your money. A sixth of every sale belongs to the tax office.',
      severity: 50_000 + failed.amount,
    });
  } else if (failed) {
    lessons.push({
      big: fmt(failed.amount),
      title: 'tax bill you could not pay',
      body: `Year ${failed.period} made ${fmt(failed.breakdown.profit)} of taxable profit, but stock only counts as a cost when it sells, so the profit was not in the bank. ${failed.breakdown.onAccountDue > 0 ? `The first bill also took ${fmt(failed.breakdown.onAccountDue)} in advance for next year.` : ''}`.trim(),
      lesson: 'Profit is not cash. Put a quarter of every profitable month aside for tax.',
      severity: 50_000 + failed.amount,
    });
  }
  const used = s.tax.bills.reduce((sum, b) => sum + b.breakdown.lossesUsed, 0);
  if (used > 0) {
    lessons.push({
      big: fmt(used * PROFIT_TAX_RATE),
      title: 'of tax saved by early losses',
      body: `Your first months' losses of ${fmt(used)} were carried forward and set against later profit.`,
      lesson: 'Early losses are not wasted: they reduce later tax.',
      severity: used * PROFIT_TAX_RATE * 0.5,
    });
  }
  return lessons;
}

/** Headline when tax ended the run. */
export function taxHeadline(s: GameState): string | null {
  const failed = s.tax.failed;
  return failed
    ? `The tax office wound you up over a ${fmt(failed.amount)} ${failed.kind === 'vat' ? failed.label : `year ${failed.period} tax`} bill.`
    : null;
}

/** Mentor: warn about a bill the cash won't cover, or nudge to put tax aside. */
export function taxTip(s: GameState): string | null {
  const next = nextTaxBill(s);
  if (!next) return null;
  const monthsLeft = next.month - s.ops.month;
  if (!next.estimated && monthsLeft <= 6 && s.ops.cash < next.amount) {
    return `${fmt(next.amount)} of tax is due in month ${next.month} and you have ${fmt(s.ops.cash)}. Cut stock orders and ads now, or you will need the tax office's payment plan.`;
  }
  if (next.kind === 'vat') {
    return s.ops.cash < next.amount * 1.5 && next.amount > 2_000
      ? `About ${fmt(next.amount)} of VAT is due in month ${next.month}. It is already in your bank account: do not spend it.`
      : null;
  }
  if (next.estimated && next.amount > 5_000 && s.ops.cash < next.amount * 1.5) {
    return `You are making a profit, so a tax bill of about ${fmt(next.amount)} is coming in month ${next.month}. Keep a quarter of every profitable month aside.`;
  }
  return null;
}
