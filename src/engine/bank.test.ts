import { describe, expect, it } from 'vitest';
import { pendingApplications } from './applications';
import {
  applyBankLoan,
  BANK_AMOUNT,
  BANK_MONTHS,
  BANK_TERM_MONTHS,
  canApplyBankLoan,
} from './bank';
import { scheduledBills } from './bills';
import { careful } from './bots';
import { approvalChance, BANK_APPETITE, buildBusinessCase, GRANT_APPETITE } from './businessCase';
import { chooseMaterial } from './design';
import { buyResearch, endMonth, newGame, respond } from './game';
import { analyse } from './postmortem';
import type { GameState } from './state';

function advance(s: GameState, months: number): GameState {
  let state = s;
  for (let i = 0; i < months; i++) state = endMonth(state).state;
  return state;
}

/** A glass design, desk research and a survey in month 1; on the day job, results by month 3. */
function researched(seed: number): GameState {
  const s = chooseMaterial(newGame('sprig', seed), 'glass');
  return advance(buyResearch(buyResearch(s, 'desk'), 'survey'), 2);
}

/** A run whose bank application (made in month 2) went the given way. */
function decided(outcome: 'approved' | 'rejected'): { before: GameState; after: GameState } {
  for (let seed = 1; seed <= 80; seed++) {
    const before = applyBankLoan(researched(seed));
    const after = advance(before, BANK_MONTHS);
    if (after.funding.applications[0]?.status === outcome) return { before, after };
  }
  throw new Error(`no ${outcome} bank application in 80 seeds`);
}

const offerOf = (s: GameState) => s.inbox.find((e) => e.kind === 'bankOffer');

describe('bank start-up loan', () => {
  it('can be applied for from the first month, judged on the business case', () => {
    const s = newGame('sprig', 1);
    expect(canApplyBankLoan(s)).toBeNull();
    const applied = applyBankLoan(s);
    const app = pendingApplications(applied)[0];
    expect(app?.kind).toBe('bank');
    expect(app?.amount).toBe(BANK_AMOUNT);
    expect(app?.chance).toBeCloseTo(approvalChance(buildBusinessCase(s), BANK_APPETITE));
    expect(canApplyBankLoan(applied)).not.toBeNull();
    expect(applyBankLoan(applied)).toBe(applied);
  });

  it('has its own appetite: harder than the grant on guesswork', () => {
    const guessed = buildBusinessCase(newGame('sprig', 1));
    expect(approvalChance(guessed, BANK_APPETITE)).toBeLessThan(
      approvalChance(guessed, GRANT_APPETITE),
    );
    const better = buildBusinessCase(researched(1));
    expect(approvalChance(better, BANK_APPETITE)).toBeGreaterThan(
      approvalChance(guessed, BANK_APPETITE),
    );
  });

  it('on approval offers the loan, spelling out the personal guarantee', () => {
    const { before, after } = decided('approved');
    expect(after.ops.cash - before.ops.cash).toBeLessThan(BANK_AMOUNT);
    expect(after.ops.loans).toHaveLength(0);
    const offer = offerOf(after);
    expect(offer?.tier).toBe('modal');
    expect(offer?.character).toBe('bank');
    expect(offer?.choices.map((c) => c.id)).toEqual(['accept', 'decline']);
    expect(offer?.body).toMatch(/personal(ly)? guarantee/i);
    expect(canApplyBankLoan(after)).not.toBeNull();
  });

  it('accepting pays the money in and schedules every repayment as a bill', () => {
    const { after } = decided('approved');
    const offer = offerOf(after);
    if (!offer) throw new Error('no offer');
    const taken = respond(after, offer.id, 'accept');
    expect(taken.ops.cash - after.ops.cash).toBe(BANK_AMOUNT);
    expect(taken.ops.loans).toHaveLength(1);
    expect(taken.ops.loans[0]?.personalGuarantee).toBe(true);
    expect(taken.stats.loanTaken).toBe(true);
    const repayments = scheduledBills(taken).filter((b) => b.kind === 'loan');
    expect(repayments).toHaveLength(BANK_TERM_MONTHS);
    expect(repayments[0]?.month).toBe(taken.ops.month);
    expect(canApplyBankLoan(taken)).not.toBeNull();

    // The first repayment leaves with the next month's cash.
    const { report } = endMonth(taken);
    expect(report.core.loanPayments).toBeCloseTo(repayments[0]?.amount ?? 0);
  });

  it('declining leaves no debt and lets you apply again later', () => {
    const { after } = decided('approved');
    const offer = offerOf(after);
    if (!offer) throw new Error('no offer');
    const declined = respond(after, offer.id, 'decline');
    expect(declined.ops.loans).toHaveLength(0);
    expect(declined.stats.loanTaken).toBe(false);
    expect(canApplyBankLoan(declined)).toBeNull();
  });

  it('explains a rejection in plain words and allows reapplying', () => {
    const { after } = decided('rejected');
    const letter = after.inbox.find((e) => e.kind === 'bankRejected');
    expect(letter?.tier).toBe('modal');
    expect(letter?.character).toBe('bank');
    expect(letter?.choices).toEqual([]);
    expect(after.funding.applications[0]?.concerns.length).toBeGreaterThan(0);
    expect(canApplyBankLoan(after)).toBeNull();
  });

  it('is deterministic per seed', () => {
    const a = advance(applyBankLoan(researched(7)), BANK_MONTHS);
    const b = advance(applyBankLoan(researched(7)), BANK_MONTHS);
    expect(a.funding.applications).toEqual(b.funding.applications);
  });

  it('never arrives unasked, however long you sell', () => {
    for (const seed of [1, 2, 3]) {
      let s = newGame('sprig', seed);
      let sold = 0;
      while (s.status === 'playing') {
        const { state, report } = endMonth(careful(s));
        expect(report.events.map((e) => e.kind)).not.toContain('bankOffer');
        if (report.core.unitsWeb + report.core.unitsRetail > 0) sold++;
        s = state;
      }
      expect(sold).toBeGreaterThan(3);
    }
  });

  it('leaves the founder owing the bank personally if the company fails', () => {
    const { after } = decided('approved');
    const offer = offerOf(after);
    if (!offer) throw new Error('no offer');
    const taken = respond(after, offer.id, 'accept');
    const broke: GameState = { ...taken, ops: { ...taken.ops, cash: -100_000 } };
    const lost = endMonth(broke).state;
    expect(lost.status).toBe('lost');
    const lesson = analyse(lost).lessons.find((l) => l.title.includes('personally'));
    expect(lesson).toBeDefined();
  });
});
