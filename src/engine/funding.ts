/**
 * Funding: the day job (bootstrapping) and friends-and-family money. Savings alone can't
 * reach a factory order, so every player picks a route early.
 */

import type { Application } from './applications';
import { raiseEvent, type EventDef } from './events';
import type { Lesson } from './postmortem';
import { stream } from './rng';
import type { MonthContext } from './systems';
import { addFeed, isLaunched, type GameState } from './state';

/** Monthly take-home pay from the day job, paid into the company. */
export const DAY_JOB_INCOME = 2_500;
/** Stage times multiply by this while the founder keeps the day job. */
export const DAY_JOB_SLOWDOWN = 2;
/** Monthly chance that a rival launches first while you work part-time, before launch. */
export const RIVAL_CHANCE = 0.08;
export const FAMILY_MIN = 10_000;
export const FAMILY_MAX = 20_000;
/** What family implicitly value the company at before their money: a small stake. */
const FAMILY_PRE_MONEY = 150_000;

const LENDERS = [
  { who: 'your parents', whose: "your parents'" },
  { who: 'your aunt Rosa', whose: "your aunt Rosa's" },
  { who: 'your brother Tom', whose: "your brother Tom's" },
  { who: 'your old flatmate Sam', whose: "your old flatmate Sam's" },
] as const;

export interface FamilyMoney {
  amount: number;
  /** Share of the company they get, 0..1. */
  share: number;
  who: string;
  whose: string;
  month: number;
}

export interface FundingState {
  dayJob: boolean;
  family: FamilyMoney | null;
  /** Grant (and later loan) applications, pending and decided. */
  applications: Application[];
}

export function initialFunding(): FundingState {
  return { dayJob: true, family: null, applications: [] };
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-GB');

/** How long a stage of `base` months takes at the founder's current pace. */
export function stageMonths(s: GameState, base: number): number {
  return s.funding.dayJob ? base * DAY_JOB_SLOWDOWN : base;
}

export function canQuitDayJob(s: GameState): string | null {
  return s.funding.dayJob ? null : 'You already quit';
}

/** Go full time: no more salary, normal pace. Work in progress speeds up. */
export function quitDayJob(state: GameState): GameState {
  if (canQuitDayJob(state)) return state;
  const s = structuredClone(state);
  s.funding.dayJob = false;
  s.ops.salary = 0;
  if (s.prototype.status === 'building') {
    // The months still to go (this one included) now pass twice as fast.
    const left = s.prototype.readyMonth - s.ops.month + 1;
    s.prototype.readyMonth = s.ops.month + Math.ceil(left / DAY_JOB_SLOWDOWN) - 1;
  }
  addFeed(s, 'You quit your day job. Full time on the company now.');
  return s;
}

/** What friends and family would put in, and for what stake. Fixed per run. */
export function familyOffer(s: GameState): Omit<FamilyMoney, 'month'> {
  const rng = stream(s.seed, 'family');
  const steps = (FAMILY_MAX - FAMILY_MIN) / 1_000;
  const amount = FAMILY_MIN + Math.floor(rng() * (steps + 1)) * 1_000;
  const lender = LENDERS[Math.floor(rng() * LENDERS.length)] ?? LENDERS[0];
  return { amount, share: amount / (FAMILY_PRE_MONEY + amount), ...lender };
}

export function canAskFamily(s: GameState): string | null {
  if (s.funding.family) return 'You already asked';
  return null;
}

export function askFamily(state: GameState): GameState {
  if (canAskFamily(state)) return state;
  const s = structuredClone(state);
  const offer = familyOffer(s);
  s.funding.family = { ...offer, month: s.ops.month };
  s.ops.cash += offer.amount;
  s.ledger.funding += offer.amount;
  s.ownership *= 1 - offer.share;
  addFeed(
    s,
    `${capitalise(offer.who)} put in €${fmt(offer.amount)} for ${pct(offer.share)} of the company.`,
    'good',
  );
  return s;
}

/** The Funding stage is done once money beyond savings is in, or the first batch is paid for. */
export function fundingDone(s: GameState): boolean {
  return (
    s.funding.family !== null ||
    s.funding.applications.some((a) => a.status === 'approved') ||
    s.stats.investorTaken ||
    s.stats.loanTaken ||
    s.crowdfunding.success ||
    s.stats.unitsOrdered > 0
  );
}

/** Mentor's early warning: savings won't reach a factory order. */
export function fundingTip(s: GameState): string | null {
  if (s.ops.month > 2 || s.funding.family || s.stats.investorTaken) return null;
  const deposit = (500 * s.knowledge.unitCost.median) / 2;
  return `€${fmt(s.ops.cash)} won't get you to a factory order. A prototype is €8,000, and even 500 units need about €${fmt(deposit)} up front, plus the rest on delivery. Decide now how you'll fund it.`;
}

export const RIVAL_LAUNCH: EventDef = {
  kind: 'rivalLaunch',
  once: true,
  weight: () => 0,
  create: () => ({
    title: 'A rival got there first',
    body: 'While you built in the evenings, a competitor launched something very like your product. Some of your future customers have already bought theirs.',
    character: 'rival',
    tone: 'bad',
    tier: 'modal',
    choices: [],
    data: {},
    luck: 'unlucky',
  }),
  onCreate: (s) => {
    s.ops.modifiers.push({
      label: 'Rival on the market',
      organicMult: 0.75,
      appealMult: 1,
      monthsLeft: 999,
    });
  },
};

/** Month step (after events): a slow, part-time founder may be beaten to market. */
export function stepRival(s: GameState, ctx: MonthContext): void {
  if (!s.funding.dayJob || isLaunched(s) || s.offersMade.includes(RIVAL_LAUNCH.kind)) return;
  // Keep to two full pop-ups a month.
  if (ctx.events.filter((e) => e.tier === 'modal').length >= 2) return;
  const rng = stream(s.seed, 'rival', ctx.month);
  if (rng() >= RIVAL_CHANCE) return;
  s.offersMade.push(RIVAL_LAUNCH.kind);
  ctx.events.push(raiseEvent(s, RIVAL_LAUNCH, rng));
}

/** Post-mortem: whose savings went down with the company. */
export function fundingLessons(s: GameState): Lesson[] {
  const family = s.funding.family;
  if (s.status !== 'lost' || !family) return [];
  return [
    {
      big: `€${fmt(family.amount)}`,
      title: `of ${family.whose} savings, lost`,
      body: `${capitalise(family.who)} put it in for ${pct(family.share)} of the company in month ${family.month}. It went down with the business.`,
      lesson: 'Family money is cheap until it is gone. Only take what they can afford to lose.',
      severity: family.amount * 1.2,
    },
  ];
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function pct(share: number): string {
  return `${(share * 100).toFixed(0)}%`;
}
