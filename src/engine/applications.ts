/**
 * Funding applications judged on a business case: submitted now, decided months later.
 * Shared by the grant, the bank loan and a pitch to Marta, so the roadmap can show every
 * pending one.
 */

import { approvalChance, buildBusinessCase, caseConcerns, type Appetite } from './businessCase';
import { stream } from './rng';
import type { GameState } from './state';

export type ApplicationKind = 'grant' | 'bank' | 'angel';

export interface Application {
  kind: ApplicationKind;
  amount: number;
  appliedMonth: number;
  /** Decided at the end of this month. */
  decideMonth: number;
  /** Approval chance of the case as submitted. */
  chance: number;
  precision: number;
  /** The weaknesses a funder would cite, in plain words. */
  concerns: string[];
  status: 'pending' | 'approved' | 'rejected';
  /** The panel's draw, 0..1: approved when below `chance`. Set when decided. */
  roll: number | null;
}

export function pendingApplications(s: GameState): Application[] {
  return s.funding.applications.filter((a) => a.status === 'pending');
}

/** Judge the current business case and file an application (mutates `s`). */
export function submitApplication(
  s: GameState,
  kind: ApplicationKind,
  amount: number,
  appetite: Appetite,
  months: number,
): Application {
  const c = buildBusinessCase(s);
  const app: Application = {
    kind,
    amount,
    appliedMonth: s.ops.month,
    decideMonth: s.ops.month + months - 1,
    chance: approvalChance(c, appetite),
    precision: c.precision,
    concerns: caseConcerns(c),
    status: 'pending',
    roll: null,
  };
  s.funding.applications.push(app);
  return app;
}

/**
 * Decide every application of `kind` due by `month` (mutates them). The draw depends only on
 * the seed, kind and month applied, so a better case is never unluckier than a worse one.
 */
export function decideDue(s: GameState, kind: ApplicationKind, month: number): Application[] {
  const due = pendingApplications(s).filter((a) => a.kind === kind && a.decideMonth <= month);
  for (const app of due) {
    app.roll = stream(s.seed, 'application', kind, app.appliedMonth)();
    app.status = app.roll < app.chance ? 'approved' : 'rejected';
  }
  return due;
}

/** The application of `kind` decided most recently (only one of a kind is pending at a time). */
export function lastDecided(s: GameState, kind: ApplicationKind): Application | undefined {
  return s.funding.applications.findLast((a) => a.kind === kind && a.roll !== null);
}
