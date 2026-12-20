/**
 * Funding: the day job (bootstrapping) and friends-and-family money. Savings alone can't
 * reach a factory order, so every player picks a route early.
 */

import { gbp, num, pct } from './format';
import type { Application } from './applications';
import type { DeclinedOffer } from './declinedFunding';
import { REST_OF_RUN, unitCostFor } from './economics';
import type { FamilyMoney } from './family';
import { DAY_JOB_SLOWDOWN } from './pace';
import { methodOutlook, toolingDue } from './manufacturing';
import { productById } from './products';
import { raiseEvent, type EventDef } from './events';
import type { Lesson } from './postmortem';
import { companyValue, founderScore } from './score';
import { stream } from './rng';
import type { MonthContext } from './systems';
import { addFeed, isLaunched, type GameState } from './state';

/** What the founder can spare from the day job's pay each month, paid into the company. With
 * £3,000 of pre-launch costs, savings last about nine months on the job and five without. */
export const DAY_JOB_INCOME = 1_300;
/** Monthly chance that a rival launches first while you work part-time, before launch. */
export const RIVAL_CHANCE = 0.08;
/** Share of word-of-mouth customers the rival takes for the rest of the run. */
export const RIVAL_SHARE = 0.25;
export {
  askFamily,
  canAskFamily,
  FAMILY_MAX,
  FAMILY_MIN,
  FAMILY_REPAY_MONTHS,
  familyOffer,
  familyOfferText,
  type FamilyMoney,
} from './family';

export interface FundingState {
  dayJob: boolean;
  /** Friends-and-family money: lent free until the company turns a profit. */
  family: FamilyMoney | null;
  /** Grant and bank loan applications, pending and decided. */
  applications: Application[];
  /** Month a rival launched first while you kept the day job, if one did. */
  rivalMonth: number | null;
  /** Investor and bank offers turned down, for the post-mortem. */
  declined: DeclinedOffer[];
}

export function initialFunding(): FundingState {
  return { dayJob: true, family: null, applications: [], rivalMonth: null, declined: [] };
}

export { DAY_JOB_SLOWDOWN, stageMonths } from './pace';

export function canQuitDayJob(s: GameState): string | null {
  return s.funding.dayJob ? null : 'You already quit';
}

/** Go full time: no more salary, normal pace. Work in progress speeds up. */
export function quitDayJob(state: GameState): GameState {
  if (canQuitDayJob(state)) return state;
  const s = structuredClone(state);
  s.funding.dayJob = false;
  s.ops.salary = 0;
  // Work in progress: the months still to go (this one included) now pass twice as fast.
  const speedUp = (readyMonth: number) => {
    const left = readyMonth - s.ops.month + 1;
    return s.ops.month + Math.ceil(left / DAY_JOB_SLOWDOWN) - 1;
  };
  if (s.prototype.status === 'building') s.prototype.readyMonth = speedUp(s.prototype.readyMonth);
  for (const p of s.pendingResearch) p.readyMonth = speedUp(p.readyMonth);
  addFeed(s, 'You quit your day job. Full time on the company now.');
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

/** The cheapest first batch on the player's estimates: the smallest order any maker takes,
 * priced with its method and volume discount, and what it needs up front (deposit and tooling). */
export function fundingNeed(s: GameState): { units: number; method: string; upFront: number } {
  let best = { units: 0, method: '', upFront: Infinity };
  for (const m of productById(s.productId).methods) {
    const units = m.sizes[0] ?? 0;
    const unitCost = unitCostFor(units, methodOutlook(s, m.id).unitCost.median);
    const upFront = toolingDue(s, m.id) + (units * unitCost) / 2;
    if (upFront < best.upFront) best = { units, method: m.name, upFront };
  }
  return best;
}

/** Mentor's early warning: savings won't reach a factory order. */
export function fundingTip(s: GameState, prototypeCost: number): string | null {
  if (s.ops.month > 2 || s.funding.family || s.stats.investorTaken) return null;
  const need = fundingNeed(s);
  const prototype =
    s.prototype.status === 'none' ? `A prototype is ${gbp(prototypeCost)}, and e` : 'E';
  return `${gbp(s.ops.cash)} won't get you to a factory order. ${prototype}ven the smallest batch, ${num(need.units)} units (${need.method.toLowerCase()}), needs about ${gbp(need.upFront)} up front, plus the rest on delivery and months of running costs. Decide now how you'll fund it.`;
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
    data: { share: RIVAL_SHARE },
    luck: 'unlucky',
  }),
  onCreate: (s) => {
    s.ops.modifiers.push({
      label: 'Rival on the market',
      organicMult: 1 - RIVAL_SHARE,
      appealMult: 1,
      monthsLeft: REST_OF_RUN,
    });
  },
};

/** Month step (after events): a slow, part-time founder may be beaten to market. */
export function stepRival(s: GameState, ctx: MonthContext): void {
  if (!s.funding.dayJob || isLaunched(s) || s.offersMade.includes(RIVAL_LAUNCH.kind)) return;
  const rng = stream(s.seed, 'rival', ctx.month);
  if (rng() >= RIVAL_CHANCE) return;
  s.offersMade.push(RIVAL_LAUNCH.kind);
  s.funding.rivalMonth = ctx.month;
  ctx.events.push(raiseEvent(s, RIVAL_LAUNCH, rng));
}

/** Post-mortem (family lessons live in `family.ts`): funding that came too slowly or cost too much, and a
 * rival who beat a part-time founder to market. */
export function fundingLessons(s: GameState): Lesson[] {
  const lessons: Lesson[] = [];
  const waiting = s.funding.applications.find((a) => a.status === 'pending');
  if (s.status === 'lost' && waiting) {
    const what = { grant: 'a grant', bank: 'a bank loan', angel: "Marta's" }[waiting.kind];
    lessons.push({
      big: gbp(waiting.amount),
      title: `waiting on ${what} decision when the cash ran out`,
      body: `You applied in month ${waiting.appliedMonth}. The decision was due at the end of month ${waiting.decideMonth}, too late to help.`,
      lesson: 'Slow money needs a long runway. Apply while there are months of cash left.',
      severity: 18_000 + waiting.amount * 0.2,
    });
  }

  const given = 1 - s.ownership;
  if (s.status === 'won' && s.stats.investorTaken && given >= 0.3) {
    const value = companyValue(s);
    const funders = value - founderScore(s);
    const grant = s.funding.applications.some((a) => a.kind === 'grant');
    lessons.push({
      big: pct(given),
      title: 'of the company given away for funding',
      body: `The company is worth about ${gbp(value)}, and ${gbp(funders)} of that is now your funders'. ${grant ? 'Grants and loans cost no shares at all.' : 'You never tried the innovation grant, which costs no shares at all.'}`,
      lesson: 'Equity is the dearest money there is. Use it for what grants and loans cannot fund.',
      severity: 4_000 + funders * 0.1,
    });
  }

  if (s.funding.rivalMonth !== null) {
    const launched = isLaunched(s);
    lessons.push({
      big: `Month ${s.funding.rivalMonth}`,
      title: 'a rival launched first',
      body: launched
        ? 'You were still building in the evenings around the day job. The rival took about a quarter of the customers who would have found you by word of mouth.'
        : 'You were still building in the evenings around the day job, and never caught up.',
      lesson:
        'The day job pays the bills but doubles every stage. Go full time once the idea is proven.',
      severity: 8_000 + s.stats.unitsSold * 2,
    });
  }
  return lessons;
}
