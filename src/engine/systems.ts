/**
 * Registry of per-system hooks for the monthly turn and for event definitions that live
 * outside `events.ts`. Systems (tax, funding, design...) add one line each here.
 *
 * Both lists are functions, not constants, so import cycles between a system module and
 * `game.ts` can never hit an uninitialised binding.
 */

import type { CoreResult } from './economics';
import { ANGEL_OFFER, ANGEL_REJECTED, stepAngel } from './angel';
import { BANK_OFFER, BANK_REJECTED, stepBank } from './bank';
import type { EventDef } from './events';
import { FAMILY_REPAY, stepFamily } from './family';
import { RIVAL_LAUNCH, stepRival } from './funding';
import { CUSTOMS_HOLD, stepCustoms, stepManufacturing, TOOLING_READY } from './manufacturing';
import { GRANT_APPROVED, GRANT_REJECTED, stepGrant } from './grant';
import { stepTax, TAX_PLAN_OFFER } from './tax';
import { stepVat, VAT_REGISTERED } from './vat';
import { stepUpgrade, UPGRADE_OFFER, UPGRADE_READY } from './upgrade';
import { HELPER_OFFER, stepHelper } from './helper';
import { MARKETPLACE_OFFER, stepMarketplace } from './marketplace';
import { stepAutoReorder } from './autoReorder';
import { stepInvestor } from './investorTargets';
import type { GameEvent, GameState, ResearchResult } from './state';

/** What a monthly step can see and add to. Push to `events`/`research` to report them. */
export interface MonthContext {
  /** The month being played (before `ops.month` was incremented). */
  month: number;
  core: CoreResult;
  sellingMonth: boolean;
  research: ResearchResult[];
  events: GameEvent[];
}

export type MonthStep = (s: GameState, ctx: MonthContext) => void;

/**
 * Where a step runs inside `endMonth`:
 * - `afterSales`: after the sales simulation and learning from sales, before research lands.
 * - `afterBuilds`: after research, prototype and crowdfunding resolve, before the dice.
 * - `afterEvents`: after dice events and offers, before history, status and the ledger reset.
 */
export type MonthPhase = 'afterSales' | 'afterBuilds' | 'afterEvents';

/** Steps per phase, run in list order. Mutate `s` in place. */
export function monthSteps(): Record<MonthPhase, MonthStep[]> {
  return {
    afterSales: [],
    afterBuilds: [stepManufacturing, stepGrant, stepBank, stepAngel],
    afterEvents: [
      stepTax,
      stepVat,
      // Before the post-launch offers, which wait for a month with no other decision.
      stepFamily,
      stepRival,
      stepCustoms,
      stepUpgrade,
      stepHelper,
      stepMarketplace,
      stepAutoReorder,
      stepInvestor,
    ],
  };
}

/** Event definitions owned by other modules, so `respond` can resolve their choices. */
export function systemEvents(): EventDef[] {
  return [
    RIVAL_LAUNCH,
    TOOLING_READY,
    CUSTOMS_HOLD,
    GRANT_APPROVED,
    GRANT_REJECTED,
    BANK_OFFER,
    BANK_REJECTED,
    VAT_REGISTERED,
    TAX_PLAN_OFFER,
    UPGRADE_OFFER,
    UPGRADE_READY,
    HELPER_OFFER,
    MARKETPLACE_OFFER,
    FAMILY_REPAY,
    ANGEL_OFFER,
    ANGEL_REJECTED,
  ];
}
