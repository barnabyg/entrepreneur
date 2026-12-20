/**
 * The innovation grant: about £25,000, no equity and no repayment, decided three months
 * after applying, on the strength of the business case.
 */

import { moveCash } from './cashflow';
import { gbp } from './format';
import { decideDue, lastDecided, pendingApplications, submitApplication } from './applications';
import { GRANT_APPETITE } from './businessCase';
import { raiseEvent, variant, type EventDef } from './events';
import { stream } from './rng';
import { addFeed, type GameState } from './state';
import type { MonthContext } from './systems';

export const GRANT_AMOUNT = 80_000;
/** Months from applying to the decision, the month of applying included. */
export const GRANT_MONTHS = 3;

export function canApplyGrant(s: GameState): string | null {
  const grants = s.funding.applications.filter((a) => a.kind === 'grant');
  if (grants.some((a) => a.status === 'approved')) return 'You already have the grant';
  if (pendingApplications(s).some((a) => a.kind === 'grant')) return 'Decision pending';
  return null;
}

export function applyGrant(state: GameState): GameState {
  if (canApplyGrant(state)) return state;
  const s = structuredClone(state);
  const app = submitApplication(s, 'grant', GRANT_AMOUNT, GRANT_APPETITE, GRANT_MONTHS);
  addFeed(
    s,
    `You applied for the innovation grant. Decision at the end of month ${app.decideMonth}.`,
  );
  return s;
}

/** Data the reveal animates: chance and the panel's draw, both 0..1. */
const revealData = (s: GameState) => {
  const app = lastDecided(s, 'grant');
  return { amount: GRANT_AMOUNT, chance: app?.chance ?? 0, roll: app?.roll ?? 0 };
};

export const GRANT_APPROVED: EventDef = {
  kind: 'grantApproved',
  weight: () => 0,
  create: (s) => ({
    title: 'Your grant is approved',
    body: `The panel liked your business case. ${gbp(GRANT_AMOUNT)} is on its way: no shares, nothing to pay back.`,
    character: 'grant',
    tone: 'good',
    tier: 'modal',
    choices: [],
    data: revealData(s),
    // A long shot that came in was luck, not the case.
    luck: (lastDecided(s, 'grant')?.chance ?? 1) < 0.3 ? 'lucky' : null,
  }),
};

export const GRANT_REJECTED: EventDef = {
  kind: 'grantRejected',
  weight: () => 0,
  create: (s) => {
    const concerns = lastDecided(s, 'grant')?.concerns ?? [];
    return {
      ...variant(s, 'grantRejected', [
        {
          title: 'Grant application turned down',
          body: concerns.length
            ? `The panel said no this time. ${concerns.join(' ')} Fix that and apply again.`
            : 'Your case was solid, but the panel funded other projects this round. You can apply again.',
        },
        {
          title: 'Turned down again',
          body: concerns.length
            ? `The panel still is not convinced. ${concerns.join(' ')} A stronger case stands a better chance.`
            : 'The panel liked your case but ran out of money for this round. You can try once more.',
        },
      ]),
      character: 'grant',
      tone: 'bad',
      tier: 'modal',
      choices: [],
      data: revealData(s),
      // A strong case turned down was bad luck, not a bad plan.
      luck: (lastDecided(s, 'grant')?.chance ?? 0) >= 0.6 ? 'unlucky' : null,
    };
  },
};

/** Month step (after builds): decide applications that are due and reveal the result. */
export function stepGrant(s: GameState, ctx: MonthContext): void {
  for (const app of decideDue(s, 'grant', ctx.month)) {
    if (app.status === 'approved') {
      moveCash(s, 'grant', app.amount);
      s.ledger.funding += app.amount;
    }
    const def = app.status === 'approved' ? GRANT_APPROVED : GRANT_REJECTED;
    ctx.events.push(raiseEvent(s, def, stream(s.seed, 'grant', 'event', ctx.month)));
  }
}
