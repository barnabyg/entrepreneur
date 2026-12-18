/**
 * The cashbook: every pound that enters or leaves the bank, by named category, month by
 * month. Player actions and systems move cash through `moveCash`; the month's sales
 * simulation (which works on `Ops` alone, shared with forecasts) is recorded afterwards by
 * `recordTurn`. `closeCashMonth` files the month: opening cash plus its lines is always
 * exactly the closing cash. Anything that moved cash without naming it shows as `other`.
 */

import type { CoreResult } from './economics';
import type { GameState } from './state';

/** Categories in display order: money in first, then money out. */
export const CASH_CATEGORIES = [
  'sales',
  'retail',
  'refunds',
  'dayJob',
  'crowdfunding',
  'grant',
  'investment',
  'loanIn',
  'stockDeposit',
  'stockBalance',
  'ads',
  'shipping',
  'marketplace',
  'storage',
  'overhead',
  'wages',
  'research',
  'development',
  'fees',
  'loanRepayment',
  'vat',
  'profitTax',
  'other',
] as const;

export type CashCategory = (typeof CASH_CATEGORIES)[number];

export const CASH_LABELS: Record<CashCategory, string> = {
  sales: 'Online sales',
  retail: 'Shop payments',
  refunds: 'Refunds',
  dayJob: 'Day job',
  crowdfunding: 'Crowdfunding',
  grant: 'Grant',
  investment: 'Investment',
  loanIn: 'Loans received',
  stockDeposit: 'Stock deposits',
  stockBalance: 'Stock balance',
  ads: 'Ads',
  shipping: 'Shipping & fees',
  marketplace: 'Marketplace fees',
  storage: 'Storage',
  overhead: 'Running costs',
  wages: 'Staff wages',
  research: 'Research',
  development: 'Prototype & tooling',
  fees: 'Crowdfunding fee',
  loanRepayment: 'Loan repayments',
  vat: 'VAT',
  profitTax: 'Profit tax',
  other: 'Other',
};

/** What a category covers, for tooltips. */
export const CASH_NOTES: Partial<Record<CashCategory, string>> = {
  overhead: 'Rent, tools, software and what you live on: more once you are selling.',
  dayJob: 'Your salary, paid into the company while you keep the day job.',
  sales: 'Takings from your web shop, VAT included.',
  retail: 'Shops pay half the price, 60 days after they sell.',
  stockBalance: 'The second half of a factory order, paid when it arrives.',
  stockDeposit: 'Half of a factory order, paid when you place it.',
  development: 'Prototypes, material changes, moulds and fixes.',
  shipping: 'Shipping, packing and card fees on every web order.',
  fees: 'The platform fee to start a crowdfunding campaign.',
  loanRepayment: 'The monthly payment on your bills, interest included.',
};

export interface CashLine {
  category: CashCategory;
  amount: number;
}

export interface CashMonth {
  month: number;
  opening: number;
  closing: number;
  /** Non-zero lines in `CASH_CATEGORIES` order. Opening plus their sum is the closing cash. */
  lines: CashLine[];
}

export interface Cashbook {
  /** The month in progress so far. */
  open: Partial<Record<CashCategory, number>>;
  /** Months played, oldest first. */
  months: CashMonth[];
}

export function initialCashbook(): Cashbook {
  return { open: {}, months: [] };
}

function note(s: GameState, category: CashCategory, amount: number): void {
  if (amount === 0) return;
  s.cashbook.open[category] = (s.cashbook.open[category] ?? 0) + amount;
}

/** Move cash in (positive) or out (negative) under a named category. Mutates `s`. */
export function moveCash(s: GameState, category: CashCategory, amount: number): void {
  s.ops.cash += amount;
  note(s, category, amount);
}

/** Record the cash the month's sales simulation already moved. */
export function recordTurn(s: GameState, core: CoreResult): void {
  note(s, 'stockBalance', -core.balancePaid);
  note(s, 'sales', core.revenueWeb);
  note(s, 'refunds', -core.refunds);
  note(s, 'retail', core.retailCollected);
  note(s, 'dayJob', core.salary);
  note(s, 'ads', -core.ads);
  note(s, 'shipping', -core.shipping);
  note(s, 'marketplace', -core.marketplaceFees);
  note(s, 'storage', -core.storage);
  note(s, 'overhead', -core.overhead);
  note(s, 'wages', -core.wages);
  // One line per month, the payment the bills show; the interest in it is still a tax cost.
  note(s, 'loanRepayment', -core.loanPayments);
}

/** Below this a line is floating-point dust, not money. */
const CRUMB = 1e-6;

/** File the month: its lines from `opening` to the cash now, then start a new month. */
export function closeCashMonth(s: GameState, month: number, opening: number): CashMonth {
  const open = s.cashbook.open;
  const named = CASH_CATEGORIES.reduce((sum, c) => sum + (open[c] ?? 0), 0);
  const unnamed = s.ops.cash - opening - named;
  if (Math.abs(unnamed) >= CRUMB) open.other = (open.other ?? 0) + unnamed;
  const lines = CASH_CATEGORIES.flatMap((category) => {
    const amount = open[category] ?? 0;
    return Math.abs(amount) >= CRUMB ? [{ category, amount }] : [];
  });
  const filed: CashMonth = { month, opening, closing: s.ops.cash, lines };
  s.cashbook.months.push(filed);
  s.cashbook.open = {};
  return filed;
}

/** The breakdown of a month played, if any. */
export function cashMonth(s: GameState, month: number): CashMonth | null {
  return s.cashbook.months.find((m) => m.month === month) ?? null;
}

/** Money in and money out of a month, for summaries. */
export function cashTotals(m: CashMonth): { in: number; out: number } {
  let inflow = 0;
  let outflow = 0;
  for (const l of m.lines) {
    if (l.amount > 0) inflow += l.amount;
    else outflow -= l.amount;
  }
  return { in: inflow, out: outflow };
}

/**
 * Last month's cash in one line: money in, money out and the running costs within it, all
 * from the filed breakdown. Nothing before the first month is played.
 */
export function lastMonthSummary(
  s: GameState,
): { month: number; in: number; out: number; runningCosts: number } | null {
  const m = s.cashbook.months.at(-1);
  if (!m) return null;
  const overhead = m.lines.find((l) => l.category === 'overhead')?.amount ?? 0;
  return { month: m.month, ...cashTotals(m), runningCosts: -overhead };
}
