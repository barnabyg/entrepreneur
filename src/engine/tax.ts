/**
 * Tax: the cash trap that sinks profitable start-ups. Profit tax is assessed on each
 * financial year (accrual profit: stock is a cost only when sold) and billed nine months
 * later. Bills of every kind live in `s.tax.bills`; this module pays them, runs the payment
 * plan and the warnings, and keeps the calendar. What VAT bills say lives in `vat.ts`.
 */

import { moveCash } from './cashflow';
import { MAX_MONTHS, YEAR_MONTHS, yearOf } from './calendar';
import { raiseEvent, type EventDef } from './events';
import { gbp } from './format';
import type { Lesson } from './postmortem';
import { stream } from './rng';
import type { MonthContext } from './systems';
import { addFeed, type GameEvent, type GameState } from './state';
import {
  billEvent,
  PLAN_MONTHS,
  planInstalment,
  POPUP_MONTHS,
  WARNING_MONTHS,
  type Assessment,
  type BillCopy,
  type BillEventKind,
  type CalendarEntry,
  type ProfitBill,
  type TaxBill,
} from './taxBill';
import { initialVat, VAT_COPY, vatEstimate, type VatState } from './vat';

export { YEAR_MONTHS, yearOf } from './calendar';
export {
  PLAN_INTEREST,
  PLAN_MONTHS,
  POPUP_MONTHS,
  WARNING_MONTHS,
  type Assessment,
  type BillStatus,
  type CalendarEntry,
  type ProfitBill,
  type TaxBill,
  type TaxKind,
  type VatBill,
} from './taxBill';

export const PROFIT_TAX_RATE = 0.25;
/** Months after the year end that the bill is due: year 1's bill is due in month 21. */
export const PROFIT_TAX_DELAY = 9;
/** Earlier losses can cut at most this share of a year's profit: a profitable year pays. */
export const LOSS_RELIEF_SHARE = 0.5;
/** A profit-tax bill at least this big is a moment to survive: paying it gets a full pop-up. */
export const BIG_TAX_BILL = 5_000;
/** Share of next year's expected tax paid in advance alongside the first bill. */
export const PAYMENT_ON_ACCOUNT = 0.5;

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

/** Work out a year's profit tax. Pure: the same rule for closing a year and for estimates. */
export function assessYear(
  profit: number,
  tax: Pick<TaxState, 'losses' | 'onAccount' | 'owedBefore'>,
): Assessment {
  const lossesUsed = profit > 0 ? Math.min(tax.losses, profit * LOSS_RELIEF_SHARE) : 0;
  const owed = Math.max(0, profit - lossesUsed) * PROFIT_TAX_RATE;
  const onAccountDue = owed > 0 && !tax.owedBefore ? owed * PAYMENT_ON_ACCOUNT : 0;
  const credit = tax.onAccount;
  return {
    profit,
    lossesUsed,
    lossesLeft: tax.losses - lossesUsed + (profit < 0 ? -profit : 0),
    tax: owed,
    onAccountDue,
    credit,
    amount: owed + onAccountDue - credit,
  };
}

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

/**
 * The tax calendar: closed bills, plan instalments and estimates for the periods in progress,
 * within the run (up to month 36). Estimates take the profit so far plus the recent monthly
 * rate for the rest of the year, so they firm up as the year goes on.
 */
export function taxCalendar(s: GameState): CalendarEntry[] {
  const entries: CalendarEntry[] = [];
  for (const bill of s.tax.bills) {
    if (bill.dueMonth > MAX_MONTHS || bill.status === 'plan') continue;
    const { id, kind, label, dueMonth, amount, status } = bill;
    entries.push({
      id,
      kind,
      label,
      month: dueMonth,
      amount,
      status,
      estimated: false,
      accrued: false,
    });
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
        accrued: false,
        status: 'due',
      });
    }
  }
  const year = yearOf(s.ops.month);
  const estimate = assessYear(projectedProfit(s, year), s.tax).amount;
  // No pin while no tax is expected: a "~£0" bill only adds noise.
  const open = !s.tax.bills.some((b) => b.id === `profit-${year}`);
  if (profitTaxDue(year) <= MAX_MONTHS && open && estimate > 0) {
    entries.push({
      id: `estimate-${year}`,
      kind: 'profit',
      label: `Year ${year} profit tax`,
      month: profitTaxDue(year),
      amount: estimate,
      estimated: true,
      accrued: false,
      status: 'due',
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

/** What profit-tax bills say. VAT's copy is `VAT_COPY` in `vat.ts`. */
const PROFIT_COPY: BillCopy<ProfitBill> = {
  warning: (bill) => ({
    title: `${bill.label}: ${gbp(bill.amount)} due in month ${bill.dueMonth}`,
    body: 'Three months to go. Make sure the cash is there when it lands.',
  }),
  due: (bill, s, short) => ({
    title: `Your tax bill: ${gbp(bill.amount)}`,
    body:
      `Year ${bill.period} profit tax is due next month, in month ${bill.dueMonth}.` +
      (bill.breakdown.onAccountDue > 0
        ? ' As your first bill, it includes half of next year’s tax, paid in advance.'
        : '') +
      (short
        ? ` You have ${gbp(s.ops.cash)}. That is not enough.`
        : ' We do not do surprises. Only deadlines.'),
  }),
  paid: (bill) =>
    bill.amount < 0
      ? {
          title: `Tax refund: ${gbp(-bill.amount)}`,
          body: `You paid too much in advance for year ${bill.period}. The difference is back in the bank.`,
        }
      : {
          title: `Tax paid: ${gbp(bill.amount)}`,
          body: `Year ${bill.period} is settled with the tax office. You survived it.`,
        },
  celebrate: (bill) => bill.amount >= BIG_TAX_BILL,
  data: (bill) => {
    const { profit, lossesUsed, lossesLeft, tax, onAccountDue, credit } = bill.breakdown;
    return { profit, lossesUsed, lossesLeft, tax, onAccountDue, credit };
  },
  failedLesson: (bill) => ({
    big: gbp(bill.amount),
    title: 'tax bill you could not pay',
    body: `Year ${bill.period} made ${gbp(bill.breakdown.profit)} of taxable profit, but stock only counts as a cost when it sells, so the profit was not in the bank. ${bill.breakdown.onAccountDue > 0 ? `The first bill also took ${gbp(bill.breakdown.onAccountDue)} in advance for next year.` : ''}`.trim(),
    lesson: 'Profit is not cash. Put a quarter of every profitable month aside for tax.',
    severity: 50_000 + bill.amount,
  }),
  headline: (bill) =>
    `The tax office wound you up over a ${gbp(bill.amount)} year ${bill.period} tax bill.`,
};

/** Every tax module question about a bill goes through its kind's copy, here. */
function copyOf<R>(bill: TaxBill, read: <B extends TaxBill>(b: B, copy: BillCopy<B>) => R): R {
  return bill.kind === 'vat' ? read(bill, VAT_COPY) : read(bill, PROFIT_COPY);
}

function raise(s: GameState, ctx: MonthContext, kind: BillEventKind, bill: TaxBill): GameEvent {
  const def = copyOf(bill, (b, copy) => billEvent(kind, b, copy));
  const event = raiseEvent(s, def, stream(s.seed, 'tax', kind, bill.id, ctx.month));
  ctx.events.push(event);
  return event;
}

function pay(s: GameState, bill: TaxBill | undefined, amount: number): void {
  moveCash(s, bill?.kind === 'vat' ? 'vat' : 'profitTax', -amount);
  s.tax.paid += amount;
}

/** The founder's answer to the payment-plan offer: instalments with interest, or pay now. */
export const TAX_PLAN_OFFER: EventDef = {
  kind: 'taxPlan',
  weight: () => 0,
  create: () => {
    throw new Error('taxPlan events are raised with billEvent');
  },
  apply: (s, _e, choice) => {
    const bill = s.tax.bills.find((b) => b.status === 'offered');
    if (!bill) return;
    if (choice === 'accept') {
      bill.status = 'plan';
      s.tax.plan = {
        billId: bill.id,
        instalment: planInstalment(bill),
        months: Array.from({ length: PLAN_MONTHS }, (_, i) => bill.dueMonth + 1 + i),
      };
      addFeed(s, `Payment plan agreed: ${PLAN_MONTHS} × ${gbp(planInstalment(bill))}.`);
    } else if (s.ops.cash >= bill.amount) {
      pay(s, bill, bill.amount);
      bill.status = 'paid';
      addFeed(s, `${bill.label} paid in full: ${gbp(bill.amount)}.`, 'good');
    } else {
      bill.status = 'missed';
      s.tax.failed = bill;
      s.status = 'lost';
      addFeed(s, `You could not pay ${gbp(bill.amount)} of tax. The company is wound up.`, 'bad');
    }
  },
};

/** " £X of earlier losses set against it, £Y carried on." when losses were used. */
function reliefNote(a: Assessment): string {
  if (a.lossesUsed <= 0) return '';
  const left =
    a.lossesLeft >= 1
      ? ` (at most half the profit), and ${gbp(a.lossesLeft)} carries on to later years`
      : '';
  return ` ${gbp(a.lossesUsed)} of earlier losses set against it${left}.`;
}

/** Close financial year `year`: assess it, carry losses forward, and issue its bill. */
function closeYear(s: GameState, year: number): void {
  const profit = yearProfit(s, year);
  const a = assessYear(profit, s.tax);
  s.tax.losses = a.lossesLeft;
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
      `Year ${year} closed with ${gbp(profit)} taxable profit.${reliefNote(a)} ${gbp(a.amount)} of tax is due in ${due}.`,
    );
  } else if (profit < 0) {
    addFeed(
      s,
      `Year ${year} closed with a ${gbp(-profit)} loss. No tax, and the loss will cut future tax.`,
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
      pay(s, bill, plan.instalment);
      plan.months.shift();
      addFeed(s, `Tax plan instalment paid: ${gbp(plan.instalment)}.`);
      if (plan.months.length === 0 && bill) {
        bill.status = 'paid';
        s.tax.plan = null;
        addFeed(s, `${bill.label} is paid off.`, 'good');
        raise(s, ctx, 'taxPaid', bill);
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
      pay(s, bill, bill.amount);
      bill.status = 'paid';
      raise(s, ctx, 'taxPaid', bill);
    } else if (!s.tax.planOffered) {
      // Offered once: the founder takes the plan or pays at once (see `TAX_PLAN_OFFER`).
      s.tax.planOffered = true;
      bill.status = 'offered';
      raise(s, ctx, 'taxPlan', bill);
    } else {
      bill.status = 'missed';
      s.tax.failed = bill;
      addFeed(s, `You could not pay ${gbp(bill.amount)} of tax. The company is wound up.`, 'bad');
    }
  }

  for (const bill of s.tax.bills) {
    if (bill.status !== 'due' || bill.amount <= 0) continue;
    // Raised now, read at the start of next month: three months, then one month, to go.
    if (bill.dueMonth - (m + 1) === WARNING_MONTHS) raise(s, ctx, 'taxWarning', bill);
    if (bill.dueMonth - (m + 1) === POPUP_MONTHS) raise(s, ctx, 'taxDue', bill);
  }
}

/** Post-mortem: the tax bill that sank the company, and losses that cut the tax. */
export function taxLessons(s: GameState): Lesson[] {
  const lessons: Lesson[] = [];
  const failed = s.tax.failed;
  if (failed) lessons.push(copyOf(failed, (b, copy) => copy.failedLesson(b)));
  const relieved = s.tax.bills.filter(
    (b): b is ProfitBill => b.kind === 'profit' && b.breakdown.lossesUsed > 0,
  );
  const used = relieved.reduce((sum, b) => sum + b.breakdown.lossesUsed, 0);
  if (used > 0) {
    const years = relieved.map((b) => `${gbp(b.breakdown.lossesUsed)} in year ${b.period}`);
    const left = s.tax.losses >= 1 ? ` ${gbp(s.tax.losses)} is still carried forward.` : '';
    lessons.push({
      big: gbp(used * PROFIT_TAX_RATE),
      title: 'of tax saved by early losses',
      body: `${gbp(used)} of your early losses was set against later profit (${years.join(', ')}), at most half of each year's profit.${left}`,
      lesson: 'Early losses are not wasted: they reduce later tax.',
      severity: used * PROFIT_TAX_RATE * 0.5,
    });
  }
  return lessons;
}

/** Headline when tax ended the run. */
export function taxHeadline(s: GameState): string | null {
  const failed = s.tax.failed;
  return failed ? copyOf(failed, (b, copy) => copy.headline(b)) : null;
}

/** Mentor: warn about a bill the cash won't cover, or nudge to put tax aside. */
export function taxTip(s: GameState): string | null {
  const next = nextTaxBill(s);
  if (!next) return null;
  const monthsLeft = next.month - s.ops.month;
  if (!next.estimated && monthsLeft <= 6 && s.ops.cash < next.amount) {
    return `${gbp(next.amount)} of tax is due in month ${next.month} and you have ${gbp(s.ops.cash)}. Cut stock orders and ads now, or you will need the tax office's payment plan.`;
  }
  if (next.kind === 'vat') {
    return s.ops.cash < next.amount * 1.5 && next.amount > 2_000
      ? `About ${gbp(next.amount)} of VAT is due in month ${next.month}. It is already in your bank account: do not spend it.`
      : null;
  }
  if (next.estimated && next.amount > 5_000 && s.ops.cash < next.amount * 1.5) {
    return `You are making a profit, so a tax bill of about ${gbp(next.amount)} is coming in month ${next.month}. Keep a quarter of every profitable month aside.`;
  }
  return null;
}
