/**
 * Marta's growth targets. Taking the angel's money commits the founder to three monthly
 * revenue checkpoints. Missing the first brings a minimum ad budget for a few months; missing
 * again costs equity through her anti-dilution clause.
 */

import { MAX_MONTHS } from './calendar';
import { gbp, pct } from './format';
import { raiseEvent, type EventDef } from './events';
import { leadTime } from './manufacturing';
import type { Lesson } from './postmortem';
import { stream } from './rng';
import type { MonthContext } from './systems';
import { addFeed, type GameState, type HistoryPoint } from './state';

/** Monthly revenue Marta expects at each checkpoint (3-month average), rising. */
export const ANGEL_TARGETS = [3_000, 8_000, 15_000] as const;
/** Months from the investment to the first checkpoint, and between checkpoints. */
export const ANGEL_CHECKPOINT_GAP = 6;
/** Before launch, the first checkpoint is at least this many months after the planned launch. */
export const ANGEL_LAUNCH_GRACE = 3;
/** Months of revenue averaged at a checkpoint, so one bad month doesn't decide it. */
export const TARGET_WINDOW = 3;
/** The minimum monthly ad budget Marta insists on after the first miss. */
export const ANGEL_AD_FLOOR = 2_000;
export const ANGEL_FLOOR_MONTHS = 3;
/** Ownership Marta moves from the founder to herself on the second and each later miss: a flat
 * 5 points of the whole company (0.05), not 5% of what the founder holds. */
export const ANGEL_PENALTY_POINTS = 0.05;

export interface Checkpoint {
  month: number;
  /** Monthly revenue target, as a 3-month average ending at `month`. */
  target: number;
  status: 'pending' | 'met' | 'missed';
  /** The 3-month average measured at the checkpoint, once resolved. */
  average: number | null;
}

/** Marta's minimum ad budget, applying from `fromMonth` to `untilMonth` inclusive. */
export interface AdFloor {
  amount: number;
  fromMonth: number;
  untilMonth: number;
  /** The player's ad budget before the floor, given back when it lifts. */
  priorBudget: number;
}

export interface InvestorTargets {
  investedMonth: number;
  checkpoints: Checkpoint[];
  adFloor: AdFloor | null;
  /** Ownership (0..1 of the company) taken through the anti-dilution clause. */
  equityLost: number;
  /** What Marta put in. Her shares carry a 1x liquidation preference on it (see `score.ts`). */
  invested: number;
  /** Marta's holding (0..1 of the company): her stake at investment, diluted by any later
   * equity round, plus what the anti-dilution clause took. */
  stake: number;
  /** Ad spend above what the player had set before the floor. */
  forcedAdSpend: number;
}

/** A checkpoint still to come, for the funding area and the "Coming up" timeline. */
export interface PendingCheckpoint {
  month: number;
  target: number;
  /** Current 3-month average revenue, ending at the last month played: the run rate. */
  average: number;
  /** Revenue already banked in the checkpoint's own window (the `TARGET_WINDOW` months ending
   * at `month`), from months played so far. */
  counted: number;
  /** Months of the checkpoint's window not played yet, including this one: 0 to 3. */
  monthsLeft: number;
  /** Revenue each remaining window month needs, on average, for the checkpoint to be met. */
  needed: number;
  /** 1-based position among Marta's checkpoints. */
  index: number;
  label: string;
  /** What the tracker measures, in words: the run rate before the window opens, then the
   * window's own banked revenue and what its remaining months need. */
  progress: string;
}

/** Average monthly revenue over the `TARGET_WINDOW` months ending at `month`; months with no
 * record (before launch) count as zero. */
export function trailingRevenue(history: readonly HistoryPoint[], month: number): number {
  const sum = history
    .filter((h) => h.month > month - TARGET_WINDOW && h.month <= month)
    .reduce((total, h) => total + h.revenue, 0);
  return sum / TARGET_WINDOW;
}

/** When the founder expects to start selling: the first batch's arrival, or one lead time out. */
function plannedLaunch(s: GameState): number {
  if (s.stats.launchMonth !== null) return s.stats.launchMonth;
  const arrivals = s.ops.orders.map((o) => o.arrivesMonth);
  return arrivals.length > 0 ? Math.min(...arrivals) : s.ops.month + leadTime(s);
}

/** The checkpoints Marta would set if her money came in this month. */
export function planCheckpoints(s: GameState): { month: number; target: number }[] {
  const first = Math.max(s.ops.month + ANGEL_CHECKPOINT_GAP, plannedLaunch(s) + ANGEL_LAUNCH_GRACE);
  return ANGEL_TARGETS.map((target, i) => ({
    month: first + i * ANGEL_CHECKPOINT_GAP,
    target,
  })).filter((c) => c.month <= MAX_MONTHS);
}

/** "£4,000 a month by month 14, £10,000 by month 20 and £20,000 by month 26". */
export function describeTargets(plan: readonly { month: number; target: number }[]): string {
  const parts = plan.map(
    (c, i) => `${gbp(c.target)}${i === 0 ? ' a month' : ''} by month ${c.month}`,
  );
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`;
}

/** Commit the founder to Marta's checkpoints (on accepting `invested` for `stake` of the company). */
export function startTargets(
  s: GameState,
  plan: readonly { month: number; target: number }[],
  { invested, stake }: { invested: number; stake: number } = { invested: 0, stake: 0 },
) {
  s.investor = {
    investedMonth: s.ops.month,
    checkpoints: plan.map((c) => ({ ...c, status: 'pending', average: null })),
    adFloor: null,
    equityLost: 0,
    forcedAdSpend: 0,
    invested,
    stake,
  };
}

/** The ad budget Marta insists on right now, or 0. */
export function adFloor(s: GameState): number {
  return floorIn(s.investor?.adFloor ?? null, s.ops.month);
}

/**
 * The ad budget a floor sets in `month`, or 0 once it has run out. The month step and the cash
 * forecast both use it, so they charge the floor in the same months.
 */
export function floorIn(
  floor: Pick<AdFloor, 'amount' | 'untilMonth'> | null,
  month: number,
): number {
  return floor && month <= floor.untilMonth ? floor.amount : 0;
}

/** Checkpoints still to come, with progress against each. */
export function pendingCheckpoints(s: GameState): PendingCheckpoint[] {
  const investor = s.investor;
  if (!investor) return [];
  const average = trailingRevenue(s.history, s.ops.month - 1);
  return investor.checkpoints.flatMap((c, i) => {
    if (c.status !== 'pending') return [];
    const first = c.month - TARGET_WINDOW + 1;
    const counted = s.history
      .filter((h) => h.month >= first && h.month <= c.month && h.month < s.ops.month)
      .reduce((total, h) => total + h.revenue, 0);
    const monthsLeft = Math.min(TARGET_WINDOW, c.month - Math.max(s.ops.month, first) + 1);
    const shortfall = Math.max(0, c.target * TARGET_WINDOW - counted);
    const needed = monthsLeft > 0 ? shortfall / monthsLeft : 0;
    return [
      {
        month: c.month,
        target: c.target,
        average,
        counted,
        monthsLeft,
        needed,
        index: i + 1,
        label: `Marta's target: ${gbp(c.target)} a month`,
        progress: progressText(c, s.ops.month, { average, counted, monthsLeft, needed }),
      },
    ];
  });
}

/**
 * The tracker line for a pending checkpoint. Until its window opens it shows the run rate,
 * labelled as such; once the window is open it shows what the checkpoint will actually count,
 * because the months still to play (this one included) decide the result.
 */
function progressText(
  c: Checkpoint,
  current: number,
  p: { average: number; counted: number; monthsLeft: number; needed: number },
): string {
  const first = c.month - TARGET_WINDOW + 1;
  if (current < first) return `last 3 months: ${gbp(p.average)} a month`;
  const window = `months ${first}–${c.month} count`;
  const banked = current > first ? `: ${gbp(p.counted)} so far` : '';
  if (p.monthsLeft <= 0) return `${window}${banked}`;
  if (p.needed <= 0) return `${window}${banked}, target reached`;
  const rest =
    p.monthsLeft === 1
      ? `this month needs ${gbp(p.needed)}`
      : `months ${current}–${c.month} need ${gbp(p.needed)} a month`;
  return `${window}${banked}; ${rest}`;
}

/** For the ownership tooltip: equity lost to missed targets, if any. */
export function ownershipNote(s: GameState): string | null {
  const lost = s.investor?.equityLost ?? 0;
  if (lost <= 0) return null;
  const shown = Math.round(lost * 1000) / 10;
  return `Marta took ${shown}% for missed targets (anti-dilution clause).`;
}

function checkpointEvent(
  s: GameState,
  cp: Checkpoint,
  consequence: 'met' | 'floor' | 'dilution',
  extra: { lifted: boolean; taken: number },
): EventDef {
  const of = `${gbp(cp.average ?? 0)} a month against her ${gbp(cp.target)}`;
  const body =
    consequence === 'met'
      ? `You averaged ${of} over the last three months.${extra.lifted ? ' She drops her minimum ad budget.' : ''}`
      : consequence === 'floor'
        ? `You averaged ${of}. She insists on growth spending: your ad budget cannot go below ${gbp(ANGEL_AD_FLOOR)} a month for the next ${ANGEL_FLOOR_MONTHS} months.`
        : `You averaged ${of}. She invokes the anti-dilution clause and moves ${pct(extra.taken)} of the company from you to her. You now own ${pct(s.ownership)}.`;
  return {
    kind: 'angelCheckpoint',
    weight: () => 0,
    create: () => ({
      title: consequence === 'met' ? 'Marta is pleased' : 'Marta: you missed the target',
      body,
      character: 'marta',
      tone: consequence === 'met' ? 'good' : 'bad',
      tier: 'modal',
      choices: [],
      data: {
        month: cp.month,
        target: cp.target,
        average: cp.average ?? 0,
        taken: extra.taken,
      },
      luck: null,
    }),
  };
}

/**
 * The month's investor bookkeeping, after month `month` is played (`ops.month` already moved
 * on): count forced ad spend, end an expired ad floor, and resolve a checkpoint that falls in
 * this month. `revenue` and `ads` are this month's, which `s.history` does not hold yet.
 */
export function evaluateCheckpoints(s: GameState, month: number, revenue: number, ads = 0) {
  const investor = s.investor;
  if (!investor) return [];
  const floor = investor.adFloor;
  if (floor && month >= floor.fromMonth && month <= floor.untilMonth) {
    investor.forcedAdSpend += Math.max(0, Math.min(ads, floor.amount) - floor.priorBudget);
  }
  if (floor && month >= floor.untilMonth) {
    liftFloor(s);
    addFeed(s, 'Marta lifts her minimum ad budget.');
  }
  const cp = investor.checkpoints.find((c) => c.month === month && c.status === 'pending');
  if (!cp) return [];
  const recent = [...s.history.filter((h) => h.month !== month), { ...pointFor(month), revenue }];
  cp.average = trailingRevenue(recent, month);
  const misses = investor.checkpoints.filter((c) => c.status === 'missed').length;
  let consequence: 'met' | 'floor' | 'dilution';
  let lifted = false;
  let taken = 0;
  if (cp.average >= cp.target) {
    cp.status = 'met';
    consequence = 'met';
    lifted = investor.adFloor !== null;
    liftFloor(s);
  } else if (misses === 0) {
    cp.status = 'missed';
    consequence = 'floor';
    investor.adFloor = {
      amount: ANGEL_AD_FLOOR,
      fromMonth: month + 1,
      untilMonth: month + ANGEL_FLOOR_MONTHS,
      priorBudget: s.ops.adBudget,
    };
    s.ops.adBudget = Math.max(s.ops.adBudget, ANGEL_AD_FLOOR);
  } else {
    cp.status = 'missed';
    consequence = 'dilution';
    taken = Math.min(ANGEL_PENALTY_POINTS, s.ownership);
    s.ownership -= taken;
    investor.equityLost += taken;
    investor.stake += taken;
    addFeed(s, `Marta took ${pct(taken)} of the company from you for a missed target.`, 'bad');
  }
  const def = checkpointEvent(s, cp, consequence, { lifted, taken });
  return [raiseEvent(s, def, stream(s.seed, 'angel', 'checkpoint', month))];
}

/** End Marta's ad floor and give back the budget the player had, unless they raised it since. */
function liftFloor(s: GameState): void {
  const floor = s.investor?.adFloor;
  if (!floor || !s.investor) return;
  if (s.ops.adBudget <= floor.amount) s.ops.adBudget = floor.priorBudget;
  s.investor.adFloor = null;
}

function pointFor(month: number): HistoryPoint {
  return {
    month,
    cash: 0,
    revenue: 0,
    operatingProfit: 0,
    recurringCashFlow: 0,
    unitsSold: 0,
    unitsWeb: 0,
    unitsRetail: 0,
    stock: 0,
    luck: null,
  };
}

/** Month step (after events): Marta's checkpoints and ad floor. */
export function stepInvestor(s: GameState, ctx: MonthContext): void {
  const revenue = ctx.core.revenueWeb + ctx.core.revenueRetail;
  ctx.events.push(...evaluateCheckpoints(s, ctx.month, revenue, ctx.core.ads));
}

/** Post-mortem: what missing Marta's targets cost. */
export function investorLessons(s: GameState): Lesson[] {
  const investor = s.investor;
  if (!investor) return [];
  const missed = investor.checkpoints.filter((c) => c.status === 'missed').length;
  if (missed === 0) return [];
  const parts: string[] = [];
  if (investor.equityLost > 0) {
    parts.push(`Her anti-dilution clause took ${pct(investor.equityLost)} of the company.`);
  }
  if (investor.forcedAdSpend > 0) {
    parts.push(`Her minimum ad budget forced ${gbp(investor.forcedAdSpend)} of extra ad spend.`);
  }
  return [
    {
      big: `${missed} of ${investor.checkpoints.length}`,
      title: "of Marta's growth targets missed",
      body: `You took her money in month ${investor.investedMonth}. ${parts.join(' ')}`.trim(),
      lesson: 'Investor money comes with expectations. Take it when your plan can meet them.',
      severity: 5_000 + investor.forcedAdSpend + investor.equityLost * 200_000,
    },
  ];
}
