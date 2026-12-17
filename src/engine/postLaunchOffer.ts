/**
 * When a post-launch decision (the upgrade, the helper) is offered: once a run, some months
 * after launch, inside its window, never in a month that already brought a decision, by
 * chance at first and for sure from a set month.
 */

import { stream } from './rng';
import type { MonthContext } from './systems';
import { isLaunched, type EventKind, type GameState } from './state';

export interface OfferWindow {
  kind: EventKind;
  /** The RNG namespace of the system making the offer. */
  namespace: string;
  /** Selling months after launch before it can come. */
  afterLaunch: number;
  firstMonth: number;
  lastMonth: number;
  /** Chance each month before `sureMonth`. */
  chance: number;
  /** From this month it comes for sure, so every run that gets this far sees it. */
  sureMonth: number;
}

/** One new decision a month is plenty: whether this month already brought one. */
export function decisionThisMonth(ctx: MonthContext): boolean {
  return ctx.events.some((e) => e.choices.length > 0);
}

/** Whether the offer should be made this month. */
export function postLaunchOfferDue(s: GameState, ctx: MonthContext, w: OfferWindow): boolean {
  const launch = s.stats.launchMonth;
  if (!isLaunched(s) || launch === null || s.offersMade.includes(w.kind)) return false;
  if (ctx.month - launch < w.afterLaunch || ctx.month < w.firstMonth || ctx.month > w.lastMonth) {
    return false;
  }
  if (decisionThisMonth(ctx)) return false;
  return ctx.month >= w.sureMonth || stream(s.seed, w.namespace, 'offer', ctx.month)() < w.chance;
}
