/**
 * Marta Voss, the angel investor. She never backs a company without a product on sale: once
 * it has sold for a few months the founder can pitch her, and she judges the pitch on traction
 * (revenue, growth, margins and how well the founder's numbers match what happened). Her answer
 * comes at the end of the month, like the bank's. A yes is an offer priced on trailing revenue,
 * with growth targets set relative to it; the founder can still turn it down.
 */

import { decideDue, lastDecided, pendingApplications, type Application } from './applications';
import { approvalChance, buildBusinessCase, type Appetite } from './businessCase';
import { moveCash } from './cashflow';
import { expectedDemand } from './economics';
import { raiseEvent, type EventDef } from './events';
import { gbp, num, pct } from './format';
import {
  ANGEL_AD_FLOOR,
  ANGEL_FLOOR_MONTHS,
  ANGEL_PENALTY_POINTS,
  describeTargets,
  planCheckpoints,
  startTargets,
  recentRevenue,
  TARGET_WINDOW,
} from './investorTargets';
import { believedFacts } from './knowledge';
import type { Lesson } from './postmortem';
import { stream } from './rng';
import type { MonthContext } from './systems';
import { addFeed, type GameState, type HistoryPoint } from './state';

/** Months the product must have been on sale before Marta will hear a pitch. */
export const ANGEL_MIN_SALES_MONTHS = 3;
/** Months to wait after a no (or a turned-down offer) before pitching again. */
export const ANGEL_RETRY_MONTHS = 6;
/** Pitches allowed per run. */
export const ANGEL_MAX_PITCHES = 2;
/** Months from pitching to her answer, the month of the pitch included: like the bank. */
export const ANGEL_MONTHS = 1;
/** Lower floor and ceiling than `BANK_APPETITE`: she never says yes as readily as a bank backs a
 * well-evidenced plan. Its input is traction, which is far harder to score well on than the
 * precision of researched estimates, so a gentler curve still leaves a new shop well short. */
export const ANGEL_APPETITE: Appetite = { floor: 0.01, ceiling: 0.85, curve: 1.5 };
/** Monthly revenue (3-month average) at which the revenue term is fully convincing. */
export const ANGEL_REVENUE_BAR = 15_000;
/** Revenue growth across the window (later half over earlier half, less 1) that fully convinces. */
export const ANGEL_GROWTH_BAR = 0.4;
/** Unit margin, as a share of the price, that fully convinces. */
export const ANGEL_MARGIN_BAR = 0.4;
/** Sales months the growth term looks back over, at most. */
export const ANGEL_GROWTH_MONTHS = 6;
/** Her pre-money valuation: this multiple of annual revenue at the current run rate. */
export const ANGEL_REVENUE_MULTIPLE = 1.5;
/** ...never below this. */
export const ANGEL_MIN_PRE_MONEY = 60_000;
/** She invests this share of her pre-money valuation, within the bounds below. */
export const ANGEL_RAISE_SHARE = 0.4;
export const ANGEL_MIN_AMOUNT = 25_000;
export const ANGEL_MAX_AMOUNT = 120_000;

export type TractionTerm = 'revenue' | 'growth' | 'margin' | 'accuracy';

const WEIGHTS: Record<TractionTerm, number> = {
  revenue: 0.3,
  growth: 0.3,
  margin: 0.2,
  accuracy: 0.2,
};

export interface TractionScore {
  term: TractionTerm;
  /** 0 (no evidence) to 1 (fully convincing). */
  score: number;
  weight: number;
  /** What Marta would say if this were the weakest number. */
  words: string;
}

export interface AngelCase {
  /** 3-month average monthly revenue, ending last month. */
  average: number;
  terms: TractionScore[];
  /** Weighted traction, 0..1. */
  traction: number;
  chance: number;
  /** Her main concern, in plain words. */
  weakest: string;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mean = (xs: readonly number[]) =>
  xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

/** Months played since launch, oldest first. */
export function salesHistory(s: GameState): HistoryPoint[] {
  const launch = s.stats.launchMonth;
  return launch === null ? [] : s.history.filter((h) => h.month >= launch);
}

/** Months the product has been on sale (months played since launch). */
export function salesMonths(s: GameState): number {
  return salesHistory(s).length;
}

function growthTerm(sales: readonly HistoryPoint[]): TractionScore {
  const window = sales.slice(-ANGEL_GROWTH_MONTHS);
  const half = Math.floor(window.length / 2);
  const earlier = mean(window.slice(0, half).map((h) => h.revenue));
  const later = mean(window.slice(-half).map((h) => h.revenue));
  const growth = earlier > 0 ? later / earlier - 1 : later > 0 ? 1 : 0;
  const months = window.length;
  const words =
    growth < -0.05
      ? `Marta wants to see growth: revenue has been falling for ${months} months.`
      : growth < 0.05
        ? `Marta wants to see growth: revenue has been flat for ${months} months.`
        : `Marta wants to see faster growth: revenue is up only ${pct(growth)} over ${months} months.`;
  return {
    term: 'growth',
    score: clamp01(growth / ANGEL_GROWTH_BAR),
    weight: WEIGHTS.growth,
    words,
  };
}

/** How close the founder's own estimates come to what the shop sold online, in months it did
 * not run out of stock. 1 when they agree, 0 when one is twice the other or worse. */
function accuracyTerm(s: GameState, sales: readonly HistoryPoint[]): TractionScore {
  const stocked = sales.slice(-TARGET_WINDOW).filter((h) => h.stock > 0);
  const actual = mean(stocked.map((h) => h.unitsWeb));
  const believed = expectedDemand(s.ops, believedFacts(s.knowledge)).web;
  const score =
    stocked.length === 0 || actual <= 0 || believed <= 0
      ? 0.5
      : clamp01(1 - Math.abs(Math.log(believed / actual)) / Math.LN2);
  return {
    term: 'accuracy',
    score,
    weight: WEIGHTS.accuracy,
    words:
      stocked.length === 0
        ? 'Marta wants numbers she can trust: you have sold out every month, so nobody knows the real demand.'
        : `Marta wants numbers she can trust: your estimates say ${num(believed)} online sales a month, and you sold ${num(actual)}.`,
  };
}

/** Marta's view of the company as it stands: each traction term, her chance and her concern. */
export function angelCase(s: GameState): AngelCase {
  const sales = salesHistory(s);
  const average = recentRevenue(s);
  const c = buildBusinessCase(s);
  const share = c.price > 0 ? c.unitMargin / c.price : 0;
  const terms: TractionScore[] = [
    {
      term: 'revenue',
      score: clamp01(average / ANGEL_REVENUE_BAR),
      weight: WEIGHTS.revenue,
      words: `Marta wants to see more sales: ${gbp(average)} a month over the last 3 months, where she looks for ${gbp(ANGEL_REVENUE_BAR)}.`,
    },
    growthTerm(sales),
    {
      term: 'margin',
      score: clamp01(share / ANGEL_MARGIN_BAR),
      weight: WEIGHTS.margin,
      words:
        c.unitMargin <= 0
          ? 'Marta wants sound margins: on your own numbers you lose money on every unit.'
          : `Marta wants sounder margins: you keep ${gbp(c.unitMargin)} a unit, ${pct(share)} of the price.`,
    },
    accuracyTerm(s, sales),
  ];
  const traction = terms.reduce((sum, t) => sum + t.score * t.weight, 0);
  const chance =
    sales.length === 0 ? 0 : approvalChance({ ...c, precision: traction }, ANGEL_APPETITE);
  // The weakest number is the one costing her the most conviction.
  const weakest = [...terms].sort((a, b) => (1 - b.score) * b.weight - (1 - a.score) * a.weight)[0];
  return { average, terms, traction, chance, weakest: weakest?.words ?? '' };
}

export function angelPitches(s: GameState): Application[] {
  return s.funding.applications.filter((a) => a.kind === 'angel');
}

/** The month Marta will next hear a pitch after her last answer, or null if nothing waits. */
export function nextPitchMonth(s: GameState): number | null {
  const last = angelPitches(s).at(-1);
  if (!last || last.status === 'pending') return null;
  return last.decideMonth + ANGEL_RETRY_MONTHS;
}

/** Why the founder cannot pitch Marta right now, or null. */
export function canPitchAngel(s: GameState): string | null {
  if (s.stats.investorTaken) return 'Marta is already on board';
  if (pendingApplications(s).some((a) => a.kind === 'angel')) return 'Marta is deciding';
  if (s.inbox.some((e) => e.kind === 'angelOffer')) return 'Answer her offer first';
  const months = salesMonths(s);
  if (months < ANGEL_MIN_SALES_MONTHS) {
    const more = ANGEL_MIN_SALES_MONTHS - months;
    return `Marta only backs products that are already selling: ${more} more month${more === 1 ? '' : 's'} of sales`;
  }
  if (angelPitches(s).length >= ANGEL_MAX_PITCHES) return 'Marta will not hear another pitch';
  const next = nextPitchMonth(s);
  if (next !== null && s.ops.month < next) return `Marta will hear you again in month ${next}`;
  return null;
}

/** Pitch Marta: she answers at the end of the month. */
export function pitchAngel(state: GameState): GameState {
  if (canPitchAngel(state)) return state;
  const s = structuredClone(state);
  const c = angelCase(s);
  const app: Application = {
    kind: 'angel',
    amount: angelTerms(s).amount,
    appliedMonth: s.ops.month,
    decideMonth: s.ops.month + ANGEL_MONTHS - 1,
    chance: c.chance,
    precision: c.traction,
    concerns: [c.weakest],
    status: 'pending',
    roll: null,
  };
  s.funding.applications.push(app);
  addFeed(s, `You pitched Marta Voss. Her answer at the end of month ${app.decideMonth}.`);
  return s;
}

/** What Marta would put in, and at what valuation, on the revenue so far. */
export function angelTerms(s: GameState): { amount: number; preMoney: number; share: number } {
  const average = recentRevenue(s);
  const preMoney = Math.max(
    ANGEL_MIN_PRE_MONEY,
    Math.round((average * 12 * ANGEL_REVENUE_MULTIPLE) / 10_000) * 10_000,
  );
  const amount = Math.min(
    ANGEL_MAX_AMOUNT,
    Math.max(ANGEL_MIN_AMOUNT, Math.round((preMoney * ANGEL_RAISE_SHARE) / 5_000) * 5_000),
  );
  return { amount, preMoney, share: amount / (preMoney + amount) };
}

/** Plain words for a chance, as the pitch screen shows it. */
export function chanceWords(chance: number): string {
  if (chance < 0.15) return 'She will almost certainly say no.';
  if (chance < 0.35) return 'She will probably say no.';
  if (chance < 0.5) return 'She might say yes, but it is less than even.';
  if (chance < 0.7) return 'She is more likely than not to say yes.';
  return 'She is likely to say yes.';
}

export const ANGEL_OFFER: EventDef = {
  kind: 'angelOffer',
  weight: () => 0,
  create: (s) => {
    const { amount, preMoney, share } = angelTerms(s);
    const plan = planCheckpoints(s);
    const targets =
      plan.length > 0
        ? ` She expects you to grow fast. She wants ${describeTargets(plan)}, each the average of the last three months. Miss one and she will insist on a ${gbp(ANGEL_AD_FLOOR)} monthly ad budget for ${ANGEL_FLOOR_MONTHS} months; miss again and she takes ${pct(ANGEL_PENALTY_POINTS)} of the company from your share each time.`
        : '';
    const planData: Record<string, number> = {};
    plan.forEach((c, i) => {
      planData[`checkpoint${i}Month`] = c.month;
      planData[`checkpoint${i}Target`] = c.target;
    });
    const app = lastDecided(s, 'angel');
    return {
      title: 'Marta will invest',
      body: `Marta Voss liked your numbers. She'll invest ${gbp(amount)} for ${Math.round(share * 100)}% of the company, valuing it at ${gbp(preMoney + amount)}.${targets}`,
      character: 'marta',
      tone: 'offer',
      tier: 'modal',
      choices: [
        {
          id: 'accept',
          label: 'Take the money',
          detail: `Give up ${Math.round(share * 100)}%. You would own ${Math.round(s.ownership * (1 - share) * 100)}% of your company.`,
        },
        {
          id: 'decline',
          label: 'Not now',
          detail: `You keep ${Math.round(s.ownership * 100)}% of your company. She may not ask again.`,
        },
      ],
      data: {
        amount,
        share,
        checkpoints: plan.length,
        chance: app?.chance ?? 0,
        roll: app?.roll ?? 0,
        ...planData,
      },
      luck: null,
    };
  },
  apply: (s, e, choice) => {
    if (choice !== 'accept') {
      addFeed(s, 'You turned down Marta’s offer.');
      return;
    }
    const amount = e.data.amount ?? 0;
    moveCash(s, 'investment', amount);
    s.ledger.funding += amount;
    s.ownership *= 1 - (e.data.share ?? 0);
    s.stats.investorTaken = true;
    // The targets she stated in the offer, so the player gets exactly what they read.
    const plan = Array.from({ length: e.data.checkpoints ?? 0 }, (_, i) => ({
      month: e.data[`checkpoint${i}Month`] ?? 0,
      target: e.data[`checkpoint${i}Target`] ?? 0,
    }));
    startTargets(s, plan, { invested: amount, stake: e.data.share ?? 0 });
    addFeed(s, `Marta invested ${gbp(amount)}.`, 'good');
  },
};

export const ANGEL_REJECTED: EventDef = {
  kind: 'angelRejected',
  weight: () => 0,
  create: (s) => {
    const app = lastDecided(s, 'angel');
    const reason = app?.concerns[0] ?? '';
    const left = ANGEL_MAX_PITCHES - angelPitches(s).length;
    const retry =
      left > 0 && app
        ? ` You can pitch her again in month ${app.decideMonth + ANGEL_RETRY_MONTHS}.`
        : ' She will not hear another pitch.';
    return {
      title: 'Marta says no',
      body: `${reason || 'Your numbers were sound, but Marta is not investing this month.'}${retry}`,
      character: 'marta',
      tone: 'bad',
      tier: 'modal',
      choices: [],
      data: { chance: app?.chance ?? 0, roll: app?.roll ?? 0 },
      luck: (app?.chance ?? 0) >= 0.6 ? 'unlucky' : null,
    };
  },
};

/** Month step (after builds): decide a pitch that is due and show her answer. */
export function stepAngel(s: GameState, ctx: MonthContext): void {
  for (const app of decideDue(s, 'angel', ctx.month)) {
    const def = app.status === 'approved' ? ANGEL_OFFER : ANGEL_REJECTED;
    ctx.events.push(raiseEvent(s, def, stream(s.seed, 'angel', 'event', ctx.month)));
  }
}

/** Post-mortem: a pitch Marta turned down, with her reason. */
export function angelLessons(s: GameState): Lesson[] {
  if (s.stats.investorTaken) return [];
  const refused = angelPitches(s).findLast((a) => a.status === 'rejected');
  if (!refused) return [];
  return [
    {
      big: `Month ${refused.decideMonth}`,
      title: 'Marta turned down your pitch',
      body: `You pitched her with a ${pct(refused.chance)} chance. ${refused.concerns[0] ?? ''}`.trim(),
      lesson:
        'Investors back traction. Pitch when the numbers are growing, not when you are desperate.',
      severity: 3_000 + (s.status === 'lost' ? 6_000 : 0),
    },
  ];
}
