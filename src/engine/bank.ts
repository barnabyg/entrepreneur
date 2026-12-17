/**
 * The bank start-up loan: applied for with the business case at any time, decided within
 * the month. On approval the bank makes an offer that spells out the personal guarantee;
 * accepting adds a loan whose repayments are bills from the next month on.
 */

import { decideDue, pendingApplications, submitApplication } from './applications';
import { BANK_APPETITE } from './businessCase';
import { loanPayment } from './economics';
import { raiseEvent, type EventDef } from './events';
import { stream } from './rng';
import { addFeed, type GameState } from './state';
import type { MonthContext } from './systems';

export const BANK_NAME = 'Harbour Bank';
export const BANK_AMOUNT = 25_000;
export const BANK_RATE = 0.085;
export const BANK_TERM_MONTHS = 60;
/** Months from applying to the decision, the month of applying included. */
export const BANK_MONTHS = 1;

const fmt = (n: number) => Math.round(n).toLocaleString('en-GB');

/** The fixed monthly repayment on the start-up loan. */
export const bankPayment = () => Math.round(loanPayment(BANK_AMOUNT, BANK_RATE, BANK_TERM_MONTHS));

export function canApplyBankLoan(s: GameState): string | null {
  if (s.ops.loans.some((l) => l.name === BANK_NAME)) return 'You already have the bank loan';
  if (pendingApplications(s).some((a) => a.kind === 'bank')) return 'Decision pending';
  if (s.inbox.some((e) => e.kind === 'bankOffer')) return 'Answer the bank’s offer first';
  return null;
}

export function applyBankLoan(state: GameState): GameState {
  if (canApplyBankLoan(state)) return state;
  const s = structuredClone(state);
  const app = submitApplication(s, 'bank', BANK_AMOUNT, BANK_APPETITE, BANK_MONTHS);
  addFeed(
    s,
    `You applied to ${BANK_NAME} for a €${fmt(BANK_AMOUNT)} start-up loan. Decision at the end of month ${app.decideMonth}.`,
  );
  return s;
}

function lastDecided(s: GameState) {
  return s.funding.applications.findLast((a) => a.kind === 'bank' && a.roll !== null);
}

/** Data the offer and the reveal show: terms, chance and the bank's draw (0..1). */
const offerData = (s: GameState) => {
  const app = lastDecided(s);
  return {
    amount: BANK_AMOUNT,
    payment: bankPayment(),
    rate: BANK_RATE,
    months: BANK_TERM_MONTHS,
    chance: app?.chance ?? 0,
    roll: app?.roll ?? 0,
  };
};

export const BANK_OFFER: EventDef = {
  kind: 'bankOffer',
  weight: () => 0,
  create: (s) => {
    const payment = bankPayment();
    const total = payment * BANK_TERM_MONTHS;
    return {
      title: `${BANK_NAME} will lend to you`,
      body: `Priya can offer €${fmt(BANK_AMOUNT)} at ${(BANK_RATE * 100).toFixed(1)}% over ${BANK_TERM_MONTHS / 12} years: €${fmt(payment)} a month from next month, €${fmt(total)} in all, whatever happens. The bank wants your personal guarantee: if the company can't pay, you do.`,
      character: 'bank',
      tone: 'offer',
      tier: 'modal',
      choices: [
        {
          id: 'accept',
          label: 'Sign and take the loan',
          detail: `€${fmt(BANK_AMOUNT)} now. You personally owe it if the company fails.`,
        },
        { id: 'decline', label: 'No thanks', detail: 'No debt, no guarantee.' },
      ],
      data: offerData(s),
      luck: (lastDecided(s)?.chance ?? 1) < 0.3 ? 'lucky' : null,
    };
  },
  apply: (s, e, choice) => {
    if (choice !== 'accept') {
      addFeed(s, `You turned down the ${BANK_NAME} loan.`);
      return;
    }
    const amount = e.data.amount ?? BANK_AMOUNT;
    s.ops.cash += amount;
    s.ledger.funding += amount;
    s.ops.loans.push({
      name: BANK_NAME,
      balance: amount,
      annualRate: e.data.rate ?? BANK_RATE,
      monthlyPayment: e.data.payment ?? bankPayment(),
      monthsLeft: e.data.months ?? BANK_TERM_MONTHS,
      personalGuarantee: true,
    });
    s.stats.loanTaken = true;
    addFeed(s, `Borrowed €${fmt(amount)} from ${BANK_NAME}, personally guaranteed.`);
  },
};

export const BANK_REJECTED: EventDef = {
  kind: 'bankRejected',
  weight: () => 0,
  create: (s) => {
    const concerns = lastDecided(s)?.concerns ?? [];
    return {
      title: 'The bank said no',
      body: concerns.length
        ? `${BANK_NAME} won't lend on this plan yet. ${concerns.join(' ')} Firm it up and apply again.`
        : `Your case was solid, but ${BANK_NAME} is lending cautiously this month. You can apply again.`,
      character: 'bank',
      tone: 'bad',
      tier: 'modal',
      choices: [],
      data: offerData(s),
      luck: (lastDecided(s)?.chance ?? 0) >= 0.6 ? 'unlucky' : null,
    };
  },
};

/** Month step (after builds): decide a due application and show the offer or the letter. */
export function stepBank(s: GameState, ctx: MonthContext): void {
  // Keep to two full pop-ups a month: a busy month pushes the decision to the next.
  if (ctx.events.filter((e) => e.tier === 'modal').length >= 2) return;
  for (const app of decideDue(s, 'bank', ctx.month)) {
    const def = app.status === 'approved' ? BANK_OFFER : BANK_REJECTED;
    ctx.events.push(raiseEvent(s, def, stream(s.seed, 'bank', 'event', ctx.month)));
  }
}
