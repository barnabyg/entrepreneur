/**
 * Tax bills of every kind and the events they raise. Profit tax (`tax.ts`) and VAT (`vat.ts`)
 * each define their own bill type and copy; the warnings, the payment plan and the event data
 * are shared here. A leaf below both, so neither imports the other's runtime code.
 */

import type { EventDef, EventDraft } from './events';
import { gbp } from './format';
import type { Lesson } from './postmortem';
import type { GameEvent, GameState } from './state';

/** `offered`: unpaid on its due date, waiting for the founder's answer to the plan offer. */
export type BillStatus = 'due' | 'paid' | 'plan' | 'offered' | 'missed';

interface BillBase {
  id: string;
  label: string;
  /** Financial year (profit tax) or quarter (VAT) the bill is for. */
  period: number;
  dueMonth: number;
  /** Pounds to pay. Negative means a refund of overpaid tax. */
  amount: number;
  status: BillStatus;
}

/** How a year's profit tax was worked out, for the pop-up and post-mortem. */
export interface Assessment {
  /** Taxable profit for the year (negative: a loss). */
  profit: number;
  /** Earlier losses used to reduce it. */
  lossesUsed: number;
  /** Losses still carried forward after this year (the half-profit cap can leave some). */
  lossesLeft: number;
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
  /** The notice three months before the bill. */
  warning: (bill: B) => Copy;
  /** The pop-up a month before the bill; `short` when the cash will not cover it. */
  due: (bill: B, s: GameState, short: boolean) => Copy;
  paid: (bill: B) => Copy;
  /** Whether paying this bill is a moment worth a full, celebratory pop-up. */
  celebrate: (bill: B) => boolean;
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
        data: { ...baseData(kind, bill, s), ...copy.data(bill) },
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
      return { ...base, ...copy.warning(bill), tone: 'neutral', tier: 'toast' };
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
      const instalment = planInstalment(bill);
      const canPay = s.ops.cash >= bill.amount;
      return {
        ...base,
        title: 'A payment plan, once',
        body: `You could not pay the ${gbp(bill.amount)} bill. We can take it in ${PLAN_MONTHS} monthly instalments of ${gbp(instalment)}, interest included. This offer is not repeated. Miss an instalment and the company is wound up.`,
        tone: 'offer',
        tier: 'modal',
        choices: [
          {
            id: 'accept',
            label: `Take the plan: ${PLAN_MONTHS} × ${gbp(instalment)}`,
            detail: `${gbp(instalment * PLAN_MONTHS - bill.amount)} of interest. From month ${bill.dueMonth + 1}.`,
          },
          {
            id: 'decline',
            label: `Pay ${gbp(bill.amount)} now`,
            detail: canPay
              ? 'No interest. It comes out of the bank today.'
              : `You have ${gbp(s.ops.cash)}. The company would be wound up.`,
          },
        ],
      };
    }
    case 'taxPaid':
      return {
        ...base,
        ...copy.paid(bill),
        tone: 'good',
        tier: copy.celebrate(bill) ? 'modal' : 'toast',
      };
  }
}

/** Each instalment of a payment plan for `bill`, interest included. */
export const planInstalment = (bill: TaxBill) => (bill.amount * (1 + PLAN_INTEREST)) / PLAN_MONTHS;

function baseData(kind: BillEventKind, bill: TaxBill, s: GameState): Record<string, number> {
  const plan =
    kind === 'taxPlan'
      ? { instalment: planInstalment(bill), months: [bill.dueMonth + 1] }
      : s.tax.plan?.billId === bill.id
        ? s.tax.plan
        : null;
  return {
    vat: bill.kind === 'vat' ? 1 : 0,
    amount: bill.amount,
    dueMonth: bill.dueMonth,
    period: bill.period,
    cash: s.ops.cash,
    ...(plan
      ? {
          instalment: plan.instalment,
          firstMonth: plan.months[0] ?? 0,
          months: kind === 'taxPlan' ? PLAN_MONTHS : plan.months.length,
        }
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
    lossesLeft: n('lossesLeft'),
    tax: n('tax'),
    onAccountDue: n('onAccountDue'),
    credit: n('credit'),
  };
}
