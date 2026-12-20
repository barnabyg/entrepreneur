/**
 * Friends-and-family money: an interest-free loan with no repayments while the company finds
 * its feet. The first time it turns a profit, they want it all back, just as the founder starts
 * to get ahead. It costs no shares.
 */

import { moveCash } from './cashflow';
import { OVERHEAD_SELLING } from './economics';
import { raiseEvent, type EventDef } from './events';
import { capitalise, gbp } from './format';
import type { Lesson } from './postmortem';
import { stream } from './rng';
import type { MonthContext } from './systems';
import { addFeed, isLaunched, type GameState, type HistoryPoint } from './state';

export const FAMILY_MIN = 15_000;
export const FAMILY_MAX = 30_000;
/** Months of operating profit averaged to decide that the company is profitable. */
export const FAMILY_PROFIT_MONTHS = 3;
/** Equal monthly instalments, when paying it all at once would leave too little in the bank. */
export const FAMILY_REPAY_MONTHS = 4;
/** Months of selling costs to keep in the bank: the same buffer the business case budgets for
 * (`CASE_RUNWAY_MONTHS` of `OVERHEAD_SELLING`). Below it, instalments are offered. */
export const FAMILY_SAFE_MONTHS = 3;
export const familySafeFloor = () => FAMILY_SAFE_MONTHS * OVERHEAD_SELLING;
/** Months after the repayment in which a stockout or a cash crunch is put down to it. */
const AFTERMATH_MONTHS = 6;

/** The profitability rule, in the words the player sees. */
export const PROFITABLE_WORDS = `operating profit above zero, on average, over ${FAMILY_PROFIT_MONTHS} months`;

const LENDERS = [
  { who: 'your parents', whose: "your parents'" },
  { who: 'your aunt Rosa', whose: "your aunt Rosa's" },
  { who: 'your brother Tom', whose: "your brother Tom's" },
  { who: 'your old flatmate Sam', whose: "your old flatmate Sam's" },
] as const;

export interface FamilyMoney {
  amount: number;
  who: string;
  whose: string;
  /** Month the money came in. */
  month: number;
  /** Month the company first turned a profit and they asked for it back, or null. */
  askedMonth: number | null;
  /** How it is being repaid, once asked: all at once, or in instalments. */
  repaid: 'now' | 'instalments' | null;
  /** Month the repayment started (the lump sum, or the month instalments were agreed). */
  repaidMonth: number | null;
  /** Cash left in the bank straight after the lump sum, or when instalments were agreed. */
  cashAfter: number | null;
}

/** The loan name used for instalments, as the bills and Coming up show it. */
export const familyLoanName = (f: Pick<FamilyMoney, 'who'>) => `Repaying ${f.who}`;

/** What friends and family would lend, and who they are. Fixed per run. */
export function familyOffer(s: GameState): Pick<FamilyMoney, 'amount' | 'who' | 'whose'> {
  const rng = stream(s.seed, 'family');
  const steps = (FAMILY_MAX - FAMILY_MIN) / 1_000;
  const amount = FAMILY_MIN + Math.floor(rng() * (steps + 1)) * 1_000;
  const lender = LENDERS[Math.floor(rng() * LENDERS.length)] ?? LENDERS[0];
  return { amount, ...lender };
}

/** The offer in the lender's terms, as the Funding route shows it. */
export function familyOfferText(s: GameState): string {
  const o = familyOffer(s);
  return `${capitalise(o.who)} will lend you ${gbp(o.amount)}. No repayments while you're finding your feet, but once the company turns a profit they'll want it all back.`;
}

export function canAskFamily(s: GameState): string | null {
  if (s.funding.family) return 'You already asked';
  return null;
}

/** Take the family money: cash now, no shares, repaid in full once the company is profitable. */
export function askFamily(state: GameState): GameState {
  if (canAskFamily(state)) return state;
  const s = structuredClone(state);
  const offer = familyOffer(s);
  s.funding.family = {
    ...offer,
    month: s.ops.month,
    askedMonth: null,
    repaid: null,
    repaidMonth: null,
    cashAfter: null,
  };
  moveCash(s, 'loanIn', offer.amount);
  s.ledger.funding += offer.amount;
  addFeed(
    s,
    `${capitalise(offer.who)} lent you ${gbp(offer.amount)}. They want it back once you make a profit.`,
    'good',
  );
  return s;
}

/**
 * Whether the company is profitable: operating profit averaged over the last
 * `FAMILY_PROFIT_MONTHS` months is above zero. Needs that many months of history.
 */
export function isProfitable(profits: readonly number[]): boolean {
  if (profits.length < FAMILY_PROFIT_MONTHS) return false;
  const recent = profits.slice(-FAMILY_PROFIT_MONTHS);
  return recent.reduce((a, b) => a + b, 0) / FAMILY_PROFIT_MONTHS > 0;
}

/** Family money taken and not yet asked for: owed once the company turns a profit. */
export function familyOwed(s: GameState): number {
  const f = s.funding.family;
  return f?.askedMonth === null ? f.amount : 0;
}

/** What is still owed to the family: the whole sum until it is paid, or the instalments left. */
export function familyOutstanding(s: GameState): number {
  const f = s.funding.family;
  if (!f || f.repaid === 'now') return 0;
  if (f.repaid === 'instalments') {
    const loan = s.ops.loans.find((l) => l.name === familyLoanName(f));
    return loan ? loan.monthlyPayment * loan.monthsLeft : 0;
  }
  return f.amount;
}

/** What the cash forecast needs to pay family money on paths that turn profitable, or null. */
export function familyForecastInput(s: GameState): { amount: number; profits: number[] } | null {
  const amount = familyOwed(s);
  return amount > 0 ? { amount, profits: s.history.map((h) => h.operatingProfit) } : null;
}

/** The forecast note while the money is owed: when the family will want it. */
export function familyForecastNote(s: GameState): string | null {
  const owed = familyOwed(s);
  const f = s.funding.family;
  if (!f || owed <= 0) return null;
  return `${gbp(owed)} due back to ${f.who} once the company is profitable (${PROFITABLE_WORDS}). Where a forecast path turns profitable, it pays the lump sum the month after.`;
}

export const FAMILY_REPAY: EventDef = {
  kind: 'familyRepay',
  weight: () => 0,
  create: (s) => {
    const f = s.funding.family;
    const amount = f?.amount ?? 0;
    const who = f?.who ?? 'your family';
    const instalment = Math.ceil(amount / FAMILY_REPAY_MONTHS);
    const canPayNow = s.ops.cash >= amount;
    const tight = s.ops.cash - amount < familySafeFloor();
    const choices = [
      ...(canPayNow
        ? [
            {
              id: 'payNow',
              label: `Pay it all now (${gbp(amount)})`,
              detail: `Leaves ${gbp(s.ops.cash - amount)} in the bank.`,
            },
          ]
        : []),
      ...(tight
        ? [
            {
              id: 'instalments',
              label: `Pay over ${FAMILY_REPAY_MONTHS} months`,
              detail: `${gbp(instalment)} a month from next month. Miss one and the company is finished.`,
            },
          ]
        : []),
    ];
    return {
      title: `Time to repay ${who}`,
      body: `Good news travels. ${capitalise(who)} would like their ${gbp(amount)} back now that you're making money.${tight ? ` Paying it all now would leave less than ${gbp(familySafeFloor())}, ${FAMILY_SAFE_MONTHS} months of running costs, so they will take it in instalments.` : ''}`,
      character: 'family',
      tone: 'bad',
      tier: 'modal',
      choices,
      data: { amount, instalment, months: FAMILY_REPAY_MONTHS },
      luck: null,
    };
  },
  apply: (s, e, choice) => {
    const f = s.funding.family;
    if (!f || f.repaid) return;
    const amount = e.data.amount ?? f.amount;
    const offered = e.choices.map((c) => c.id);
    // They don't wait: an answer that wasn't offered falls back to what was.
    const pick = offered.includes(choice) ? choice : (offered[0] ?? 'payNow');
    f.repaidMonth = s.ops.month;
    if (pick === 'instalments') {
      const payment = e.data.instalment ?? Math.ceil(amount / FAMILY_REPAY_MONTHS);
      const months = e.data.months ?? FAMILY_REPAY_MONTHS;
      s.ops.loans.push({
        name: familyLoanName(f),
        balance: amount,
        annualRate: 0,
        monthlyPayment: payment,
        monthsLeft: months,
        personalGuarantee: false,
      });
      f.repaid = 'instalments';
      f.cashAfter = s.ops.cash;
      addFeed(s, `You agreed to repay ${f.who} ${gbp(payment)} a month for ${months} months.`);
    } else {
      moveCash(s, 'loanRepayment', -amount);
      f.repaid = 'now';
      f.cashAfter = s.ops.cash;
      addFeed(s, `You paid ${f.who} back ${gbp(amount)} in full.`);
    }
  },
};

/** Month step (after events): the first profitable stretch brings the family's request. */
export function stepFamily(s: GameState, ctx: MonthContext): void {
  const f = s.funding.family;
  if (f?.askedMonth !== null) return;
  // This month's profit is not in the history yet.
  const profits = [...s.history.map((h) => h.operatingProfit), ctx.core.operatingProfit];
  if (!isProfitable(profits)) return;
  f.askedMonth = ctx.month;
  ctx.events.push(raiseEvent(s, FAMILY_REPAY, stream(s.seed, 'family', 'repay', ctx.month)));
}

/** First month after the repayment that ended with an empty shelf, while selling. */
function stockoutAfter(s: GameState, from: number): HistoryPoint | undefined {
  if (!isLaunched(s)) return undefined;
  const launch = s.stats.launchMonth ?? Infinity;
  return s.history.find(
    (h) =>
      h.month >= from && h.month < from + AFTERMATH_MONTHS && h.month >= launch && h.stock === 0,
  );
}

/** Post-mortem: whose savings were lost, and whether paying them back left the company short. */
export function familyLessons(s: GameState): Lesson[] {
  const f = s.funding.family;
  if (!f) return [];
  const lessons: Lesson[] = [];
  const outstanding = familyOutstanding(s);
  if (s.status === 'lost' && outstanding > 0) {
    const body =
      f.repaid === 'instalments'
        ? `${capitalise(f.who)} lent you ${gbp(f.amount)} in month ${f.month} and asked for it back in month ${f.askedMonth ?? f.month}. ${gbp(outstanding)} of the instalments was still owed when the company failed.`
        : `${capitalise(f.who)} lent it to you in month ${f.month}. The company never turned a profit, and cannot pay it back now.`;
    lessons.push({
      big: gbp(outstanding),
      title: `of ${f.whose} savings, lost`,
      body,
      lesson: 'Family money is cheap until it is gone. Only take what they can afford to lose.',
      severity: outstanding * 1.2,
    });
  }

  const from = f.repaidMonth;
  if (from !== null && f.cashAfter !== null) {
    const crunch = f.cashAfter < familySafeFloor();
    const stockout = stockoutAfter(s, from);
    const lostSoon =
      s.status === 'lost' && (s.history.at(-1)?.month ?? s.ops.month) < from + AFTERMATH_MONTHS;
    if (crunch || stockout || lostSoon) {
      const how =
        f.repaid === 'instalments' ? `in instalments from month ${from}` : `in month ${from}`;
      const parts = [
        `You paid ${f.who} back ${gbp(f.amount)} ${how}, leaving ${gbp(f.cashAfter)} in the bank.`,
      ];
      if (stockout) parts.push(`In month ${stockout.month} you ran out of stock.`);
      if (lostSoon) parts.push(`The cash ran out soon after.`);
      lessons.push({
        big: gbp(f.amount),
        title: `repaid to ${f.who} in month ${from}`,
        body: parts.join(' '),
        lesson: 'Family money comes due just as you get ahead. Keep the repayment in the plan.',
        severity: 6_000 + f.amount * (lostSoon ? 1 : 0.3),
      });
    }
  }
  return lessons;
}
