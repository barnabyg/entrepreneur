/**
 * VAT: prices include it, and once a year's sales cross the registration threshold a sixth of
 * every sale belongs to the tax office. The month simulation (`simulateMonth`) splits VAT off
 * sales into `ops.vatCollected`, so profit and forecasts see it; this module registers the
 * company, closes each quarter into a bill in `s.tax.bills` (kind `'vat'`) and says what VAT
 * bills say (`VAT_COPY`); the tax module's calendar, warnings, payment and plan do the rest.
 */

import { gbp } from './format';
import { YEAR_MONTHS } from './calendar';
import { raiseEvent, type EventDef } from './events';
import { stream } from './rng';
import { addFeed, type GameState } from './state';
import type { MonthContext } from './systems';
import { billEvent, type BillCopy, type CalendarEntry, type VatBill } from './taxBill';

export const VAT_RATE = 0.2;
/** Sales over the last twelve months that force registration. */
export const VAT_THRESHOLD = 85_000;

export interface VatState {
  /** Sales (VAT included) of each month played, index month - 1. */
  sales: number[];
  /** VAT included in each month's sales, index month - 1. */
  monthly: number[];
  /** First month VAT is charged, or null while below the threshold. */
  registeredMonth: number | null;
  /** The player's answer to registration. */
  choice: 'raise' | 'absorb' | null;
}

export function initialVat(): VatState {
  return { sales: [], monthly: [], registeredMonth: null, choice: null };
}

/** VAT is billed per quarter of this many months, counted from the start of the run. */
export const VAT_QUARTER_MONTHS = 3;
/** Months after a quarter ends that its VAT is due. */
export const VAT_DUE_DELAY = 1;

const quarterOf = (month: number) => Math.ceil(month / VAT_QUARTER_MONTHS);
const quarterEnd = (quarter: number) => quarter * VAT_QUARTER_MONTHS;
/** Whether a quarter ends with this month: its VAT is then billed, due `VAT_DUE_DELAY` later. */
export const endsQuarter = (month: number) => month % VAT_QUARTER_MONTHS === 0;
/** The month a quarter's VAT is due. */
export const vatDue = (quarter: number) => quarterEnd(quarter) + VAT_DUE_DELAY;

/** "Q2 VAT"; quarters count from the start of the run. */
function quarterLabel(quarter: number): string {
  return `Q${quarter} VAT`;
}

/** VAT share of a VAT-inclusive price. */
export function vatInPrice(price: number, rate = VAT_RATE): number {
  return (price * rate) / (1 + rate);
}

/** Sales over the last twelve months played. */
export function annualSales(s: GameState): number {
  return s.tax.vat.sales.slice(-YEAR_MONTHS).reduce((a, b) => a + b, 0);
}

export const VAT_REGISTERED: EventDef = {
  kind: 'vatRegistered',
  weight: () => 0,
  create: (s) => {
    const price = s.ops.price;
    const raised = Math.round(price * (1 + VAT_RATE));
    return {
      title: 'You must register for VAT',
      body: `Your sales over the last year reached ${gbp(annualSales(s))}, past the ${gbp(VAT_THRESHOLD)} threshold. From this month ${Math.round(VAT_RATE * 100)}% VAT is included in every price: of each ${gbp(price)} sale, ${gbp(vatInPrice(price))} is ours. Raise your price to ${gbp(raised)} and keep what you earn per sale but sell fewer, or keep the price and absorb a sixth of your revenue. We collect it every quarter.`,
      character: 'tax',
      tone: 'neutral',
      tier: 'modal',
      choices: [
        {
          id: 'raise',
          label: `Raise the price to ${gbp(raised)}`,
          detail: 'Same money per sale, fewer customers.',
        },
        {
          id: 'absorb',
          label: `Keep ${gbp(price)} and absorb it`,
          detail: 'Same customers, a sixth less money per sale.',
        },
      ],
      data: { price, raised, rate: VAT_RATE, sales: annualSales(s), threshold: VAT_THRESHOLD },
      luck: null,
    };
  },
  apply: (s, _e, choice) => {
    if (choice === 'raise') {
      s.ops.price = Math.round(s.ops.price * (1 + VAT_RATE));
      s.tax.vat.choice = 'raise';
      addFeed(s, `Price raised to ${gbp(s.ops.price)} to cover VAT.`);
    } else {
      s.tax.vat.choice = 'absorb';
      addFeed(s, `Price kept at ${gbp(s.ops.price)}: a sixth of each sale now goes on VAT.`);
    }
  },
};

/** What VAT bills say, for the tax module's warnings, payment and payment plan. */
export const VAT_COPY: BillCopy<VatBill> = {
  // Raised for the quarter just starting, from an estimate (see `stepVat`).
  warning: (bill) => ({
    title: `${bill.label}: about ${gbp(bill.amount)} due in month ${bill.dueMonth}`,
    body: 'Three months to go. An estimate from your recent sales: it firms up as the quarter goes on. That money is already the tax office’s.',
  }),
  // Raised as the quarter closes and read the next month, the month it is paid at the end of.
  due: (bill, s, short) => ({
    title: `${bill.label}: ${gbp(bill.amount)} due this month`,
    body:
      `The VAT your customers paid in ${monthSpan(bill.firstMonth, bill.lastMonth)} is due at the end of this month, month ${bill.dueMonth}. It was never your money.` +
      (short ? ` You have ${gbp(s.ops.cash)}. That is not enough.` : ''),
  }),
  paid: (bill) => ({
    title: `VAT paid: ${gbp(bill.amount)}`,
    body: `${bill.label} is settled with the tax office.`,
  }),
  // Quarterly VAT is routine: a notification, not a moment.
  celebrate: () => false,
  data: (bill) => ({ sales: bill.sales, vatFrom: bill.firstMonth, vatTo: bill.lastMonth }),
  failedLesson: (bill) => ({
    big: gbp(bill.amount),
    title: 'VAT bill you could not pay',
    body: `Your customers paid ${gbp(bill.amount)} of VAT in ${monthSpan(bill.firstMonth, bill.lastMonth)}. It sat in your bank account, and you spent it.`,
    lesson: 'VAT is never your money. A sixth of every sale belongs to the tax office.',
    severity: 50_000 + bill.amount,
  }),
  headline: (bill) => `The tax office wound you up over a ${gbp(bill.amount)} ${bill.label} bill.`,
};

/** "months 13–15", or "month 15" for a single month. */
function monthSpan(first: number, last: number): string {
  return first === last ? `month ${first}` : `months ${first}–${last}`;
}

/** Close a quarter's VAT into a bill due next month, and tell the player. */
function closeQuarter(s: GameState, ctx: MonthContext, quarter: number): void {
  const amount = s.ops.vatCollected;
  s.ops.vatCollected = 0;
  if (amount <= 0) return;
  // The first quarter after registration starts when VAT did, not at the quarter's start.
  const first = Math.max(
    quarterEnd(quarter) - VAT_QUARTER_MONTHS + 1,
    s.tax.vat.registeredMonth ?? 1,
  );
  const sales = s.tax.vat.sales.slice(first - 1, quarterEnd(quarter)).reduce((a, b) => a + b, 0);
  const bill: VatBill = {
    id: `vat-${quarter}`,
    kind: 'vat',
    label: quarterLabel(quarter),
    period: quarter,
    dueMonth: vatDue(quarter),
    amount,
    status: 'due',
    sales,
    firstMonth: first,
    lastMonth: quarterEnd(quarter),
  };
  s.tax.bills.push(bill);
  // Quarterly VAT is routine: a full pop-up only when the cash will not cover it.
  const tier = s.ops.cash < amount ? 'modal' : 'toast';
  const def = billEvent('taxDue', bill, VAT_COPY, tier);
  ctx.events.push(raiseEvent(s, def, stream(s.seed, 'vat', 'bill', ctx.month)));
}

/** Three months' notice of the quarter starting next month, as an estimated bill. */
function noticeNextQuarter(s: GameState, ctx: MonthContext, quarter: number): void {
  const estimate = vatEstimate(s);
  if (!estimate || estimate.amount <= 0) return;
  const first = quarterEnd(quarter) - VAT_QUARTER_MONTHS + 1;
  const bill: VatBill = {
    id: estimate.id,
    kind: 'vat',
    label: quarterLabel(quarter),
    period: quarter,
    dueMonth: vatDue(quarter),
    amount: estimate.amount,
    status: 'due',
    sales: (estimate.amount * (1 + VAT_RATE)) / VAT_RATE,
    firstMonth: first,
    lastMonth: quarterEnd(quarter),
  };
  const def = billEvent('taxWarning', bill, VAT_COPY);
  ctx.events.push(raiseEvent(s, def, stream(s.seed, 'vat', 'notice', ctx.month)));
}

/**
 * Month step (after the tax step): record sales, close the quarter into a bill, and register
 * the company once the last twelve months' sales cross the threshold.
 */
export function stepVat(s: GameState, ctx: MonthContext): void {
  const m = ctx.month;
  const vat = s.tax.vat;
  vat.sales[m - 1] = ctx.core.revenueWeb - ctx.core.refunds + ctx.core.revenueRetail;
  vat.monthly[m - 1] = ctx.core.vat;
  if (endsQuarter(m)) {
    closeQuarter(s, ctx, quarterOf(m));
    noticeNextQuarter(s, ctx, quarterOf(m) + 1);
  }

  if (vat.registeredMonth === null && annualSales(s) >= VAT_THRESHOLD) {
    vat.registeredMonth = m + 1;
    s.ops.vatRate = VAT_RATE;
    ctx.events.push(raiseEvent(s, VAT_REGISTERED, stream(s.seed, 'vat', 'registered', m)));
  }
}

/**
 * The quarter in progress as a calendar estimate: VAT collected so far plus the recent
 * monthly rate for the months left. `simulateMonth` accrues it, so forecasts already pay it.
 */
export function vatEstimate(s: GameState): CalendarEntry | null {
  const vat = s.tax.vat;
  if (vat.registeredMonth === null || s.ops.vatRate <= 0) return null;
  const month = s.ops.month;
  const quarter = quarterOf(month);
  const recent = vat.monthly.slice(Math.max(0, vat.registeredMonth - 1)).slice(-3);
  const rate = recent.length
    ? recent.reduce((a, b) => a + b, 0) / recent.length
    : vatInPrice(vat.sales[vat.sales.length - 1] ?? 0);
  const left = quarterEnd(quarter) - month + 1;
  const amount = s.ops.vatCollected + rate * left;
  return {
    id: `estimate-vat-${quarter}`,
    kind: 'vat',
    label: quarterLabel(quarter),
    month: vatDue(quarter),
    amount,
    estimated: true,
    // `simulateMonth` accrues the quarter in progress, so forecasts settle it themselves.
    accrued: true,
    status: 'due',
  };
}
