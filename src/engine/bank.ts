/**
 * The bank start-up loan: applied for with the business case at any time, decided within
 * the month. On approval the bank makes an offer that spells out the personal guarantee;
 * accepting adds a loan whose repayments are bills from the next month on.
 */

import { moveCash } from './cashflow';
import { gbp } from './format';
import { decideDue, lastDecided, pendingApplications, submitApplication } from './applications';
import { BANK_APPETITE } from './businessCase';
import { loanPayment } from './economics';
import { raiseEvent, variant, type EventDef } from './events';
import { stream } from './rng';
import { addFeed, type GameState } from './state';
import type { MonthContext } from './systems';

export const BANK_NAME = 'Harbour Bank';
export const BANK_AMOUNT = 40_000;
export const BANK_RATE = 0.085;
export const BANK_TERM_MONTHS = 60;
/** Months from applying to the decision, the month of applying included. */
export const BANK_MONTHS = 1;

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
    `You applied to ${BANK_NAME} for a ${gbp(BANK_AMOUNT)} start-up loan. Decision at the end of month ${app.decideMonth}.`,
  );
  return s;
}

/** Data the offer and the reveal show: terms, chance and the bank's draw (0..1). */
const offerData = (s: GameState) => {
  const app = lastDecided(s, 'bank');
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
      body: `Priya can offer ${gbp(BANK_AMOUNT)} at ${(BANK_RATE * 100).toFixed(1)}% over ${BANK_TERM_MONTHS / 12} years: ${gbp(payment)} a month from next month, ${gbp(total)} in all, whatever happens. The bank wants your personal guarantee: if the company can't pay, you do.`,
      character: 'bank',
      tone: 'offer',
      tier: 'modal',
      choices: [
        {
          id: 'accept',
          label: 'Sign and take the loan',
          detail: `${gbp(BANK_AMOUNT)} now. You personally owe it if the company fails.`,
        },
        { id: 'decline', label: 'No thanks', detail: 'No debt, no guarantee.' },
      ],
      data: offerData(s),
      luck: (lastDecided(s, 'bank')?.chance ?? 1) < 0.3 ? 'lucky' : null,
    };
  },
  apply: (s, e, choice) => {
    if (choice !== 'accept') {
      addFeed(s, `You turned down the ${BANK_NAME} loan.`);
      return;
    }
    const amount = e.data.amount ?? BANK_AMOUNT;
    moveCash(s, 'loanIn', amount);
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
    addFeed(s, `Borrowed ${gbp(amount)} from ${BANK_NAME}, personally guaranteed.`);
  },
};

export const BANK_REJECTED: EventDef = {
  kind: 'bankRejected',
  weight: () => 0,
  create: (s) => {
    const concerns = lastDecided(s, 'bank')?.concerns ?? [];
    return {
      title: 'The bank said no',
      body: concerns.length
        ? `${BANK_NAME} won't lend on this plan yet. ${concerns.join(' ')} Firm it up and apply again.`
        : variant(s, 'bankRejected', [
            `Your case was solid, but ${BANK_NAME} is lending cautiously this month. You can apply again.`,
            `Priya liked the plan, but the credit committee turned it down this time. You can apply again.`,
            `${BANK_NAME} has cut its lending to new companies for now. Your case was sound: try again.`,
          ]),
      character: 'bank',
      tone: 'bad',
      tier: 'modal',
      choices: [],
      data: offerData(s),
      luck: (lastDecided(s, 'bank')?.chance ?? 0) >= 0.6 ? 'unlucky' : null,
    };
  },
};

/** Month step (after builds): decide a due application and show the offer or the letter. */
export function stepBank(s: GameState, ctx: MonthContext): void {
  for (const app of decideDue(s, 'bank', ctx.month)) {
    const def = app.status === 'approved' ? BANK_OFFER : BANK_REJECTED;
    ctx.events.push(raiseEvent(s, def, stream(s.seed, 'bank', 'event', ctx.month)));
  }
}
