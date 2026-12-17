/**
 * Hire a helper, offered once a shop is selling steadily: a monthly wage plus employer costs,
 * for more customers who find you on their own (social media, customer service, local shops).
 * Worth it when many customers already find you without ads; a drain on a small shop.
 */

import { MAX_MONTHS } from './calendar';
import { expectedDemand, type Facts } from './economics';
import { raiseEvent, type EventDef } from './events';
import { gbp, num, pct } from './format';
import { recentSales } from './growth';
import { FACT_IDS, range90 } from './knowledge';
import { stream } from './rng';
import type { MonthContext } from './systems';
import { addFeed, isLaunched, type GameState } from './state';
import { unitEconomics } from './unitEconomics';

export const HELPER_SALARY = 1_900;
/** Employer National Insurance and pension on top of the salary. */
export const HELPER_EMPLOYER_COSTS = 350;
export const HELPER_MONTHLY_COST = HELPER_SALARY + HELPER_EMPLOYER_COSTS;
/** Extra customers who find you without ads, while the helper works for you. */
export const HELPER_BOOST = 0.4;
const AFTER_LAUNCH = 4;
const FIRST_MONTH = 14;
const LAST_MONTH = 30;
const CHANCE = 0.3;
const SURE_MONTH = 24;
export const HELPER_NAME = 'Ravi Mehta';

/** The player's own estimates as one world, for "what would this do" sums. */
function believed(s: GameState): Facts {
  const facts = {} as Facts;
  for (const id of FACT_IDS) facts[id] = s.knowledge[id].median;
  return facts;
}

export interface HelperOutlook {
  monthlyCost: number;
  /** Customers a month who find you without ads, on the player's estimates. */
  organic: number;
  /** Extra units a month the helper should bring, on the same estimates. */
  extraUnits: number;
  /** Profit per unit sold online after VAT, factory cost, shipping and returns: the price
   * panel's margin. */
  margin: number;
  /** 90% range of the extra margin a month: it scales with the market size estimate, so it is
   * as uncertain as that is. */
  extraMarginLow: number;
  extraMarginHigh: number;
  /** Extra sales a month needed to cover the wage. */
  breakEvenUnits: number;
  monthsLeft: number;
}

export function helperOutlook(s: GameState): HelperOutlook {
  const organic = expectedDemand(s.ops, believed(s)).organic;
  // The price panel's figure: one factory cost, VAT and returns treated the same way.
  const margin = unitEconomics(s).margin;
  const extraUnits = organic * HELPER_BOOST;
  const [extraMarginLow, extraMarginHigh] = range90({
    median: extraUnits * margin,
    sigma: s.knowledge.market.sigma,
    source: s.knowledge.market.source,
  });
  return {
    monthlyCost: HELPER_MONTHLY_COST,
    organic,
    extraUnits,
    margin,
    extraMarginLow,
    extraMarginHigh,
    breakEvenUnits: margin > 0 ? HELPER_MONTHLY_COST / margin : Infinity,
    monthsLeft: Math.max(0, MAX_MONTHS - s.ops.month + 1),
  };
}

export const HELPER_OFFER: EventDef = {
  kind: 'helperOffer',
  weight: () => 0,
  create: (s) => {
    const o = helperOutlook(s);
    return {
      title: `Hire ${HELPER_NAME}?`,
      body: `${HELPER_NAME} has run shops' social media and customer service for years and wants to join you. He would cost ${gbp(HELPER_SALARY)} a month plus ${gbp(HELPER_EMPLOYER_COSTS)} of employer National Insurance and pension: ${gbp(o.monthlyCost)} a month, every month to the end of the run: once he joins, you cannot let him go. He reckons ${pct(HELPER_BOOST)} more people would find you without ads. On your estimates about ${num(o.organic)} a month do now.`,
      character: 'helper',
      tone: 'offer',
      tier: 'modal',
      choices: [
        {
          id: 'accept',
          label: `Hire him for good (${gbp(o.monthlyCost)} a month)`,
          detail:
            o.margin > 0
              ? `He pays his way above about ${num(o.breakEvenUnits)} extra sales a month at ${gbp(o.margin)} a unit.`
              : 'At your current margin no number of extra sales pays his wage.',
        },
        {
          id: 'decline',
          label: 'Keep it a one-person company',
          detail: 'No new fixed cost. He will not ask again.',
        },
      ],
      data: {
        monthlyCost: o.monthlyCost,
        organic: o.organic,
        extraUnits: o.extraUnits,
        margin: o.margin,
        extraMarginLow: o.extraMarginLow,
        extraMarginHigh: o.extraMarginHigh,
        breakEvenUnits: o.breakEvenUnits,
        monthsLeft: o.monthsLeft,
        boost: HELPER_BOOST,
        recentSales: recentSales(s),
      },
      luck: null,
    };
  },
  apply: (s, _e, choice) => {
    if (choice !== 'accept') return;
    s.growth.helperMonth = s.ops.month;
    s.ops.payroll += HELPER_MONTHLY_COST;
    s.ops.modifiers.push({
      label: `${HELPER_NAME} on the team`,
      organicMult: 1 + HELPER_BOOST,
      appealMult: 1,
      monthsLeft: 999,
    });
    addFeed(s, `${HELPER_NAME} joined: ${gbp(HELPER_MONTHLY_COST)} a month.`, 'good');
  },
};

/** Stock on the shelf, and sales this month and last: a shop with something to grow. */
function sellingSteadily(s: GameState, ctx: MonthContext): boolean {
  const thisMonth = ctx.core.unitsWeb + ctx.core.unitsRetail;
  const lastMonth = s.history.at(-1)?.unitsSold ?? 0;
  return s.ops.stock > 0 && thisMonth > 0 && lastMonth > 0;
}

/** Month step (after events): a steady shop gets one chance to hire. Never while stocked
 * out or after a month without sales: the offer waits for a steady month. */
export function stepHelper(s: GameState, ctx: MonthContext): void {
  const launch = s.stats.launchMonth;
  if (!isLaunched(s) || launch === null || s.offersMade.includes('helperOffer')) return;
  if (ctx.month - launch < AFTER_LAUNCH || ctx.month < FIRST_MONTH || ctx.month > LAST_MONTH) {
    return;
  }
  if (ctx.events.some((e) => e.choices.length > 0)) return;
  if (!sellingSteadily(s, ctx)) return;
  if (ctx.month < SURE_MONTH && stream(s.seed, 'helper', 'offer', ctx.month)() >= CHANCE) return;
  s.offersMade.push('helperOffer');
  ctx.events.push(raiseEvent(s, HELPER_OFFER, stream(s.seed, 'helper', 'event', ctx.month)));
}
