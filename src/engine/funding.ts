/**
 * Funding: the day job (bootstrapping) and friends-and-family money. Savings alone can't
 * reach a factory order, so every player picks a route early.
 */

import { moveCash } from './cashflow';
import { capitalise, gbp, num, pct } from './format';
import type { Application } from './applications';
import type { DeclinedOffer } from './declinedFunding';
import { loanPayment, REST_OF_RUN, unitCostFor } from './economics';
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
export const FAMILY_MIN = 10_000;
export const FAMILY_MAX = 20_000;
/** What family implicitly value the company at before their money: a small stake. */
const FAMILY_PRE_MONEY = 150_000;
/** Or they lend it: a low family rate, paid back monthly over three years, no guarantee. */
export const FAMILY_LOAN_RATE = 0.03;
export const FAMILY_LOAN_MONTHS = 36;

export const familyLoanPayment = (amount: number) =>
  loanPayment(amount, FAMILY_LOAN_RATE, FAMILY_LOAN_MONTHS);

export type FamilyTerms = 'stake' | 'loan';

const LENDERS = [
  { who: 'your parents', whose: "your parents'" },
  { who: 'your aunt Rosa', whose: "your aunt Rosa's" },
  { who: 'your brother Tom', whose: "your brother Tom's" },
  { who: 'your old flatmate Sam', whose: "your old flatmate Sam's" },
] as const;

export interface FamilyMoney {
  amount: number;
  /** A stake in the company, or a loan repaid monthly. */
  terms: FamilyTerms;
  /** Share of the company they get, 0..1 (0 for a loan). */
  share: number;
  who: string;
  whose: string;
  month: number;
}

export interface FundingState {
  dayJob: boolean;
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

/** What friends and family would put in, and for what stake. Fixed per run. */
export function familyOffer(s: GameState): Omit<FamilyMoney, 'month' | 'terms'> {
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

/** Take the family money, for a small stake or as a loan. */
export function askFamily(state: GameState, terms: FamilyTerms = 'stake'): GameState {
  if (canAskFamily(state)) return state;
  const s = structuredClone(state);
  const offer = familyOffer(s);
  const share = terms === 'stake' ? offer.share : 0;
  s.funding.family = { ...offer, share, terms, month: s.ops.month };
  moveCash(s, terms === 'stake' ? 'investment' : 'loanIn', offer.amount);
  s.ledger.funding += offer.amount;
  if (terms === 'stake') {
    s.ownership *= 1 - share;
    if (s.investor) s.investor.stake *= 1 - share;
    addFeed(
      s,
      `${capitalise(offer.who)} put in ${gbp(offer.amount)} for ${pct(share)} of the company.`,
      'good',
    );
  } else {
    const payment = familyLoanPayment(offer.amount);
    s.ops.loans.push({
      name: `Loan from ${offer.who}`,
      balance: offer.amount,
      annualRate: FAMILY_LOAN_RATE,
      monthlyPayment: payment,
      monthsLeft: FAMILY_LOAN_MONTHS,
      personalGuarantee: false,
    });
    addFeed(
      s,
      `${capitalise(offer.who)} lent you ${gbp(offer.amount)}: ${gbp(payment)} a month back for ${FAMILY_LOAN_MONTHS / 12} years.`,
      'good',
    );
  }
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

/** Post-mortem: family savings lost, funding that came too slowly or cost too much, and a
 * rival who beat a part-time founder to market. */
export function fundingLessons(s: GameState): Lesson[] {
  const lessons: Lesson[] = [];
  const family = s.funding.family;
  if (s.status === 'lost' && family) {
    lessons.push({
      big: gbp(family.amount),
      title: `of ${family.whose} savings, lost`,
      body:
        family.terms === 'loan'
          ? `${capitalise(family.who)} lent it to you in month ${family.month}. The company cannot pay it back now.`
          : `${capitalise(family.who)} put it in for ${pct(family.share)} of the company in month ${family.month}. It went down with the business.`,
      lesson: 'Family money is cheap until it is gone. Only take what they can afford to lose.',
      severity: family.amount * 1.2,
    });
  }

  const waiting = s.funding.applications.find((a) => a.status === 'pending');
  if (s.status === 'lost' && waiting) {
    const what = waiting.kind === 'grant' ? 'grant' : 'bank loan';
    lessons.push({
      big: gbp(waiting.amount),
      title: `waiting on a ${what} decision when the cash ran out`,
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
