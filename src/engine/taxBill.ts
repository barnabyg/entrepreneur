/**
 * Tax bills of every kind and the events they raise. Profit tax (`tax.ts`) and VAT (`vat.ts`)
 * each define their own bill type and copy; the warnings, the payment plan and the event data
 * are shared here. A leaf below both, so neither imports the other's runtime code.
 */

import type { EventDef, EventDraft } from './events';
import { eur } from './format';
import type { Lesson } from './postmortem';
import type { GameEvent, GameState } from './state';

export type BillStatus = 'due' | 'paid' | 'plan' | 'missed';

interface BillBase {
  id: string;
  label: string;
  /** Financial year (profit tax) or quarter (VAT) the bill is for. */
  period: number;
  dueMonth: number;
  /** Euros to pay. Negative means a refund of overpaid tax. */
  amount: number;
  status: BillStatus;
}

/** How a year's profit tax was worked out, for the pop-up and post-mortem. */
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

export interface ProfitBill extends BillBase {
  kind: 'profit';
  breakdown: Assessment;
}

export interface VatBill extends BillBase {
  kind: 'vat';
  /** The quarter's sales, VAT included. */
  sales: number;
  firstMonth: number;
  lastMonth: number;
}

export type TaxBill = ProfitBill | VatBill;
export type TaxKind = TaxBill['kind'];

/** A payment plan: the bill plus this surcharge, in equal monthly instalments. */
export const PLAN_INTEREST = 0.06;
export const PLAN_MONTHS = 3;
/** The warning arrives this many months before a bill; the full pop-up one month before. */
export const WARNING_MONTHS = 3;
export const POPUP_MONTHS = 1;

/** One payment on the tax calendar: a bill, a plan instalment or an estimate. */
export interface CalendarEntry {
  /** Bill id, or `estimate-…` for a period still running. */
  id: string;
  kind: TaxKind | 'instalment';
  label: string;
  month: number;
  amount: number;
  /** True while the period is still running, so the amount may change. */
  estimated: boolean;
  /** True when `simulateMonth` already accrues it in `Ops`, so forecasts settle it themselves. */
  accrued: boolean;
  status: BillStatus;
}

export type BillEventKind = 'taxWarning' | 'taxDue' | 'taxPlan' | 'taxPaid';

interface Copy {
  title: string;
  body: string;
}

/** What one kind of bill says, and the data its pop-up reads. */
export interface BillCopy<B extends TaxBill> {
  /** The pop-up a month before the bill; `short` when the cash will not cover it. */
  due: (bill: B, s: GameState, short: boolean) => Copy;
  paid: (bill: B) => Copy;
  /** Kind-specific numbers for the pop-up, read back with `readBillEvent`. */
  data: (bill: B) => Record<string, number>;
  /** The post-mortem lesson when this bill ended the run. */
  failedLesson: (bill: B) => Lesson;
  /** The end-screen headline when this bill ended the run. */
  headline: (bill: B) => string;
}

/** The event definition for one bill: the warning, the big pop-up, the plan offer, the receipt. */
export function billEvent<B extends TaxBill>(
  kind: BillEventKind,
  bill: B,
  copy: BillCopy<B>,
  tier?: GameEvent['tier'],
): EventDef {
  return {
    kind,
    weight: () => 0,
    create: (s) => {
      const text = billEventText(kind, bill, copy, s);
      return {
        ...text,
        tier: tier ?? text.tier,
        data: { ...baseData(bill, s), ...copy.data(bill) },
        luck: null,
      };
    },
  };
}

function billEventText<B extends TaxBill>(
  kind: BillEventKind,
  bill: B,
  copy: BillCopy<B>,
  s: GameState,
): Omit<EventDraft, 'data' | 'luck'> {
  const base = { character: 'tax' as const, choices: [] };
  switch (kind) {
    case 'taxWarning':
      return {
        ...base,
        title: `${bill.label}: ${eur(bill.amount)} due in month ${bill.dueMonth}`,
        body: 'Three months to go. Make sure the cash is there when it lands.',
        tone: 'neutral',
        tier: 'toast',
      };
    case 'taxDue': {
      const short = s.ops.cash < bill.amount;
      return {
        ...base,
        ...copy.due(bill, s, short),
        tone: short ? 'bad' : 'neutral',
        tier: 'modal',
      };
    }
    case 'taxPlan': {
      const instalment = s.tax.plan?.instalment ?? 0;
      return {
        ...base,
        title: 'A payment plan, once',
        body: `You could not pay the ${eur(bill.amount)} bill. We will take it in ${PLAN_MONTHS} monthly instalments of ${eur(instalment)}, interest included. This offer is not repeated. Miss an instalment and the company is wound up.`,
        tone: 'offer',
        tier: 'modal',
      };
    }
    case 'taxPaid':
      return { ...base, ...copy.paid(bill), tone: 'good', tier: 'toast' };
  }
}

function baseData(bill: TaxBill, s: GameState): Record<string, number> {
  const plan = s.tax.plan;
  return {
    vat: bill.kind === 'vat' ? 1 : 0,
    amount: bill.amount,
    dueMonth: bill.dueMonth,
    period: bill.period,
    cash: s.ops.cash,
    ...(plan?.billId === bill.id
      ? { instalment: plan.instalment, firstMonth: plan.months[0] ?? 0, months: plan.months.length }
      : {}),
  };
}

interface BillEventBase {
  amount: number;
  dueMonth: number;
  period: number;
  /** Cash in the bank when the event was raised. */
  cash: number;
  /** The payment plan's terms, on the plan offer. */
  plan: { instalment: number; firstMonth: number; months: number } | null;
}

/** A tax event's data, typed by the kind of bill it is about. */
export type BillEventDetail =
  | (BillEventBase & { kind: 'vat'; sales: number; firstMonth: number; lastMonth: number })
  | (BillEventBase & { kind: 'profit' } & Omit<Assessment, 'amount'>);

/** Read back the numbers a tax event carries: the one place that knows the data keys. */
export function readBillEvent(event: GameEvent): BillEventDetail {
  const d = event.data;
  const n = (key: string) => d[key] ?? 0;
  const base: BillEventBase = {
    amount: n('amount'),
    dueMonth: n('dueMonth'),
    period: n('period'),
    cash: n('cash'),
    plan:
      n('instalment') > 0
        ? { instalment: n('instalment'), firstMonth: n('firstMonth'), months: n('months') }
        : null,
  };
  if (n('vat') === 1) {
    return {
      ...base,
      kind: 'vat',
      sales: n('sales'),
      firstMonth: n('vatFrom'),
      lastMonth: n('vatTo'),
    };
  }
  return {
    ...base,
    kind: 'profit',
    profit: n('profit'),
    lossesUsed: n('lossesUsed'),
    tax: n('tax'),
    onAccountDue: n('onAccountDue'),
    credit: n('credit'),
  };
}
