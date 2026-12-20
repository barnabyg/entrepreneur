/**
 * Everything pending that resolves at the end of a known month: one list, so the Coming up
 * timeline and the panels that show a single end time cannot drift apart.
 *
 * To add a kind: add it to `UpcomingKind`, then add one function for it to `SOURCES` (the
 * compiler insists on both). The UI picks an icon for each kind from a record of the same type,
 * so it fails to compile until the new kind has one.
 */

import { pendingApplications, type ApplicationKind } from './applications';
import { scheduledBills } from './bills';
import { RESEARCH } from './game';
import { num } from './format';
import { pendingCheckpoints } from './investorTargets';
import { chosenMethod, toolingName } from './manufacturing';
import type { GameState } from './state';

export type UpcomingKind =
  | 'application'
  | 'research'
  | 'prototype'
  | 'tooling'
  | 'stock'
  | 'upgrade'
  | 'campaign'
  | 'boost'
  | 'tax'
  | 'vat'
  | 'loan'
  | 'investor';

export interface UpcomingItem {
  kind: UpcomingKind;
  /** Short words for the timeline, e.g. "Grant decision". */
  label: string;
  /** The month at whose end it resolves. Never earlier than the current month. */
  month: number;
  /** Pounds involved, when there is a sum (an application, a bill, a final repayment). */
  amount?: number;
  /** True when `amount` is an estimate that may still change. */
  estimated?: boolean;
}

type Source = (s: GameState) => UpcomingItem[];

const APPLICATION_LABELS: Record<ApplicationKind, string> = {
  grant: 'Grant decision',
  bank: 'Bank loan decision',
  angel: "Marta's answer",
};

const applications: Source = (s) =>
  pendingApplications(s).map((a) => ({
    kind: 'application',
    label: APPLICATION_LABELS[a.kind],
    month: a.decideMonth,
    amount: a.amount,
  }));

const research: Source = (s) =>
  s.pendingResearch.map((r) => ({
    kind: 'research',
    label: `${RESEARCH[r.kind].label} results`,
    month: r.readyMonth,
  }));

const prototype: Source = (s) =>
  s.prototype.status === 'building'
    ? [
        {
          kind: 'prototype',
          label: s.prototype.iterating ? 'Refined prototype ready' : 'Prototype ready',
          month: s.prototype.readyMonth,
        },
      ]
    : [];

const tooling: Source = (s) => {
  const t = s.design.tooling;
  if (t.status !== 'building') return [];
  const method = chosenMethod(s);
  const name = method ? toolingName(method) : 'tooling';
  return [
    {
      kind: 'tooling',
      label: `${name[0]?.toUpperCase() ?? ''}${name.slice(1)} ready`,
      month: t.readyMonth,
    },
  ];
};

const stock: Source = (s) =>
  s.ops.orders.map((o) => ({
    kind: 'stock',
    label: `${num(o.qty)} units arrive`,
    month: Math.max(o.arrivesMonth, s.ops.month),
    amount: o.balanceDue,
  }));

const upgrade: Source = (s) =>
  s.growth.upgrade.status === 'building'
    ? [{ kind: 'upgrade', label: 'Product upgrade ready', month: s.growth.upgrade.readyMonth }]
    : [];

// A crowdfunding campaign runs for one month: it closes at the end of the month it started.
const campaign: Source = (s) =>
  s.crowdfunding.status === 'running'
    ? [{ kind: 'campaign', label: 'Crowdfunding closes', month: s.ops.month }]
    : [];

// A sales boost applies for `monthsLeft` more months, this one included.
const boost: Source = (s) =>
  s.ops.modifiers
    .filter((m) => Number.isFinite(m.monthsLeft))
    .map((m) => ({
      kind: 'boost',
      label: `${m.label} wears off`,
      month: s.ops.month + m.monthsLeft - 1,
    }));

const billsOf =
  (kind: 'tax' | 'vat'): Source =>
  (s) =>
    scheduledBills(s)
      .filter((b) => b.kind === kind)
      .map((b) => ({
        kind,
        label: b.label,
        month: b.month,
        amount: b.amount,
        estimated: b.estimated,
      }));

// Loans are repaid monthly; the timeline shows the last payment. Family money asked for and
// not yet answered is due this month.
const loans: Source = (s) => {
  const f = s.funding.family;
  const asked: UpcomingItem[] =
    f && f.askedMonth !== null && f.repaid === null
      ? [{ kind: 'loan', label: `Repay ${f.who}`, month: s.ops.month, amount: f.amount }]
      : [];
  return [
    ...asked,
    ...s.ops.loans
      .filter((l) => l.monthsLeft > 0)
      .map((l): UpcomingItem => ({
        kind: 'loan',
        label: `${l.name}: last repayment`,
        month: s.ops.month + l.monthsLeft - 1,
        amount: l.monthlyPayment,
      })),
  ];
};

// Marta's growth targets, judged at the end of each checkpoint month.
const investor: Source = (s) =>
  pendingCheckpoints(s).map((c) => ({ kind: 'investor', label: c.label, month: c.month }));

/** One source per kind. Within a month, items keep this order. */
const SOURCES: Record<UpcomingKind, Source> = {
  application: applications,
  research,
  prototype,
  tooling,
  stock,
  upgrade,
  campaign,
  boost,
  tax: billsOf('tax'),
  vat: billsOf('vat'),
  loan: loans,
  investor,
};

/** Every pending timed item, earliest first. */
export function upcoming(s: GameState): UpcomingItem[] {
  return Object.values(SOURCES)
    .flatMap((source) => source(s))
    .sort((a, b) => a.month - b.month);
}
