/**
 * Funding offers the founder turned down. Saying no to an investor or the bank is often
 * right, but when the company then runs out of cash, or cannot pay a tax bill, and the money
 * would have covered the gap, that refusal is the decision that sank it, and the post-mortem
 * says so.
 */

import { BANK_NAME } from './bank';
import { gbp, pct } from './format';
import type { Lesson } from './postmortem';
import type { EventKind, GameState } from './state';

export interface DeclinedOffer {
  kind: 'angelOffer' | 'bankOffer';
  /** The month the offer was on the table. */
  month: number;
  amount: number;
  /** Share of the company asked for (equity), 0 for a loan. */
  share: number;
  /** Monthly repayment the loan would have cost, 0 for equity. */
  payment: number;
}

const FUNDING_OFFERS: readonly EventKind[] = ['angelOffer', 'bankOffer'];

/** Called as an event is answered: remembers a declined funding offer. Mutates `s`. */
export function noteDeclinedOffer(s: GameState, eventId: number, choiceId: string): void {
  if (choiceId !== 'decline') return;
  const e = s.inbox.find((x) => x.id === eventId);
  if (!e || !FUNDING_OFFERS.includes(e.kind)) return;
  s.funding.declined.push({
    kind: e.kind === 'angelOffer' ? 'angelOffer' : 'bankOffer',
    month: e.month,
    amount: e.data.amount ?? 0,
    share: e.data.share ?? 0,
    payment: e.data.payment ?? 0,
  });
}

/** What ended the run: the cash going below zero, or a tax payment the cash could not meet. */
interface Shortfall {
  /** Plain words for the failure, after "and" in the lesson. */
  what: string;
  /** Cash a payment needed on top of what was in the bank (0 when the cash ran out). */
  due: number;
  short: number;
}

function shortfall(s: GameState, closedMonth: number): Shortfall {
  const failed = s.tax.failed;
  if (failed) {
    const plan = s.tax.plan;
    const instalment = plan?.billId === failed.id ? plan.instalment : null;
    const due = instalment ?? failed.amount;
    const label = instalment === null ? failed.label : `${failed.label} plan instalment`;
    return {
      what: `in month ${String(closedMonth)} the ${gbp(due)} ${label} could not be paid`,
      due,
      short: Math.max(0, due - s.ops.cash),
    };
  }
  if (s.ops.cash >= 0) {
    // Lost at the end with tax still open: what was left to pay of it.
    const plan = s.tax.plan;
    const open = s.tax.bills.find((b) => b.status !== 'paid' && b.amount > 0);
    const due = plan ? plan.instalment * plan.months.length : (open?.amount ?? 0);
    return {
      what: `the run ended with ${gbp(due)} of tax still unpaid`,
      due,
      short: Math.max(0, due - s.ops.cash),
    };
  }
  return {
    what: `the cash ran out in month ${String(closedMonth)}`,
    due: 0,
    short: Math.max(0, -s.ops.cash),
  };
}

/** Post-mortem: the declined offer that would have kept a failed company alive, if any. */
export function declinedFundingLessons(s: GameState): Lesson[] {
  if (s.status !== 'lost') return [];
  const closedMonth = s.history.at(-1)?.month ?? s.ops.month - 1;
  const gap = shortfall(s, closedMonth);
  const covering = s.funding.declined
    .map((d) => {
      // A loan would have cost its repayments from the month after it was signed.
      const repaid = d.payment * Math.max(0, closedMonth - d.month);
      return { d, spare: s.ops.cash + d.amount - repaid - gap.due };
    })
    .filter((x) => x.spare > 0)
    .sort((a, b) => b.d.amount - a.d.amount);
  const best = covering[0];
  if (!best) return [];
  const { d, spare } = best;
  const shortText = gap.short > 0 ? `, ${gbp(gap.short)} short` : '';
  const angel = d.kind === 'angelOffer';
  return [
    {
      big: gbp(d.amount),
      title: `turned down in month ${String(d.month)}`,
      body: angel
        ? `Marta offered ${gbp(d.amount)} for ${pct(d.share)} of the company. You kept your share, and ${gap.what}${shortText}. Her money would have covered that with ${gbp(spare)} to spare.`
        : `${BANK_NAME} offered to lend ${gbp(d.amount)}. You said no, and ${gap.what}${shortText}. The loan would have covered that, repayments and all, with ${gbp(spare)} to spare.`,
      lesson: angel
        ? 'All of a closed company is worth nothing. Take money when the plan needs it.'
        : 'Saying no to debt is wise only when you have another way to fund the gap.',
      severity: 25_000 + d.amount * 0.1,
    },
  ];
}
