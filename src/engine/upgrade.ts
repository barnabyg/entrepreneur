/**
 * A product upgrade, offered once after launch: pay a design cost and wait, and customers will
 * pay more for the improved version. How much more is uncertain until it is on sale, and each
 * unit costs a little more to make. Worth it with high sales and months left to sell; not
 * with a small shop or near the end of the level.
 */

import { MAX_MONTHS } from './calendar';
import { moveCash } from './cashflow';
import { raiseEvent, type EventDef } from './events';
import { gbp, num, pct } from './format';
import { recentSales } from './growth';
import { range90, refine, Z90, type Estimate } from './knowledge';
import { stageMonths } from './pace';
import { normal, stream } from './rng';
import type { MonthContext } from './systems';
import { addFeed, isLaunched, type GameState } from './state';
import { unitEconomics } from './unitEconomics';

export const UPGRADE_COST = 9_000;
export const UPGRADE_MONTHS = 2;
/** Rise in willingness to pay: normal, this median and spread, clamped to 0..30%. */
export const UPLIFT_MEDIAN = 0.06;
export const UPLIFT_SD = 0.05;
/** Error (log scale) of what the first month's buyers say about the rise. */
export const UPLIFT_READING_SD = 0.03;
/** A price a little under what most people would pay: the share of willingness to pay the
 * upgrade sums (and the careful bot) set the price at. */
export const PRICE_SHARE_OF_WTP = 0.92;
/** Each upgraded unit costs this much more to make. */
export const UNIT_COST_RISE = 0.05;
/** Selling months after launch before the factory suggests an upgrade. */
const AFTER_LAUNCH = 3;
/** Months in which the offer can come: early enough to pay back. */
const FIRST_MONTH = 12;
const LAST_MONTH = 26;
const CHANCE = 0.35;
/** From this month the offer comes for sure, so every run that gets this far sees it. */
const SURE_MONTH = 20;

const VERSIONS: Record<string, { name: string; feature: string }> = {
  sprig: { name: 'Sprig Plus', feature: 'a self-watering reservoir' },
  lumo: { name: 'Lumo Pro', feature: 'a brake sensor that flashes as you slow down' },
  snug: { name: 'Snug Deluxe', feature: 'a washable, raised bolster' },
};

function version(s: GameState) {
  return VERSIONS[s.productId] ?? { name: 'Version 2', feature: 'the features customers ask for' };
}

/** Pounds with pence for small sums: `£0.55`; whole pounds from £10. */
export const pence = (n: number): string => (Math.abs(n) < 10 ? `£${n.toFixed(2)}` : gbp(n));

export interface UpgradeOutlook {
  cost: number;
  months: number;
  /** 90% range of the uplift as the player sees it before deciding (a normal spread). */
  upliftLow: number;
  upliftMid: number;
  upliftHigh: number;
  /** The price rise the gain assumes: the share of the extra willingness to pay at the middle
   * estimate that the price is set at (`PRICE_SHARE_OF_WTP`). */
  priceRise: number;
  /** Extra factory cost per unit, on today's estimate. */
  extraUnitCost: number;
  /** Extra profit per unit at the middle estimate, if the price rises with it (after VAT,
   * returns and the extra factory cost). */
  gainPerUnit: number;
  /** Units to sell at the middle estimate before the upgrade has paid for itself. */
  breakEvenUnits: number;
  /** Months left in the level once it is ready. */
  monthsToSell: number;
}

/** What the upgrade looks like on the player's own estimates. */
export function upgradeOutlook(s: GameState): UpgradeOutlook {
  const months = stageMonths(s, UPGRADE_MONTHS);
  const now = unitEconomics(s);
  const extraUnitCost = now.factory * UNIT_COST_RISE;
  // The price panel's sums at the higher price: VAT and returns rise with the price.
  const priceRise = s.knowledge.wtp.median * UPLIFT_MEDIAN * PRICE_SHARE_OF_WTP;
  const raised = unitEconomics({ ...s, ops: { ...s.ops, price: s.ops.price + priceRise } });
  const gainPerUnit = raised.margin - now.margin - extraUnitCost;
  return {
    cost: UPGRADE_COST,
    months,
    upliftLow: Math.max(0, UPLIFT_MEDIAN - Z90 * UPLIFT_SD),
    upliftMid: UPLIFT_MEDIAN,
    upliftHigh: UPLIFT_MEDIAN + Z90 * UPLIFT_SD,
    priceRise,
    extraUnitCost,
    gainPerUnit,
    breakEvenUnits: gainPerUnit > 0 ? UPGRADE_COST / gainPerUnit : Infinity,
    monthsToSell: Math.max(0, MAX_MONTHS - (s.ops.month + months - 1)),
  };
}

export const UPGRADE_OFFER: EventDef = {
  kind: 'upgradeOffer',
  weight: () => 0,
  create: (s) => {
    const v = version(s);
    const o = upgradeOutlook(s);
    return {
      title: `Make the ${v.name}?`,
      body: `Customers keep asking for ${v.feature}. Mei Lin can redesign it for ${gbp(o.cost)}, ready in ${o.months} months. Each unit would cost about ${pence(o.extraUnitCost)} more to make. Nobody knows yet how much more people would pay for it.`,
      character: 'factory',
      tone: 'offer',
      tier: 'modal',
      choices: [
        {
          id: 'accept',
          label: `Develop it (${gbp(o.cost)})`,
          detail: `Pays back after about ${num(o.breakEvenUnits)} units at the middle estimate. ${o.monthsToSell} months left to sell it.`,
        },
        { id: 'decline', label: 'Keep the current design', detail: 'Keep the cash.' },
      ],
      data: {
        cost: o.cost,
        months: o.months,
        upliftLow: o.upliftLow,
        upliftMid: o.upliftMid,
        upliftHigh: o.upliftHigh,
        priceRise: o.priceRise,
        priceShare: PRICE_SHARE_OF_WTP,
        extraUnitCost: o.extraUnitCost,
        gainPerUnit: o.gainPerUnit,
        breakEvenUnits: o.breakEvenUnits,
        monthsToSell: o.monthsToSell,
        wtp: s.knowledge.wtp.median,
        recentSales: recentSales(s),
      },
      luck: null,
    };
  },
  apply: (s, e, choice) => {
    if (choice !== 'accept') return;
    const cost = e.data.cost ?? UPGRADE_COST;
    if (s.ops.cash < cost) {
      addFeed(s, `Not enough cash for the ${version(s).name}.`, 'bad');
      return;
    }
    moveCash(s, 'development', -cost);
    s.ledger.prototype += cost;
    s.growth.upgrade = {
      status: 'building',
      readyMonth: s.ops.month + stageMonths(s, UPGRADE_MONTHS) - 1,
      uplift: null,
      estimate: null,
    };
    addFeed(s, `The ${version(s).name} upgrade is in design.`);
  },
};

export const UPGRADE_READY: EventDef = {
  kind: 'upgradeReady',
  weight: () => 0,
  create: (s) => {
    const v = version(s);
    const o = upgradeOutlook(s);
    // Everything here comes from the player's reading of the first buyers, never the truth.
    const estimate = s.growth.upgrade.estimate ?? upliftPrior();
    const [low, high] = range90(estimate);
    const mid = estimate.median - 1;
    const strong = mid >= UPLIFT_MEDIAN;
    return {
      title: `The ${v.name} is on sale`,
      body: `Early buyers say they would pay about ${pct(mid)} more: about ${gbp(s.knowledge.wtp.median)}. ${strong ? 'Better than hoped.' : 'Less than hoped.'} Your price does not change by itself: raise it to earn the difference.`,
      character: 'factory',
      tone: strong ? 'good' : 'neutral',
      tier: 'modal',
      choices: [],
      data: {
        upliftEstimate: mid,
        upliftEstimateLow: low - 1,
        upliftEstimateHigh: high - 1,
        wtp: s.knowledge.wtp.median,
        upliftLow: o.upliftLow,
        upliftMid: o.upliftMid,
        upliftHigh: o.upliftHigh,
      },
      luck: high - 1 < UPLIFT_MEDIAN - UPLIFT_SD ? 'unlucky' : null,
    };
  },
};

/** What the player expects of the rise before it is on sale, as 1 + the rise. */
function upliftPrior(): Estimate {
  return {
    median: 1 + UPLIFT_MEDIAN,
    sigma: UPLIFT_SD / (1 + UPLIFT_MEDIAN),
    source: 'Mei Lin',
  };
}

function offerDue(s: GameState, ctx: MonthContext): boolean {
  const launch = s.stats.launchMonth;
  if (!isLaunched(s) || launch === null || s.offersMade.includes('upgradeOffer')) return false;
  if (ctx.month - launch < AFTER_LAUNCH || ctx.month < FIRST_MONTH || ctx.month > LAST_MONTH) {
    return false;
  }
  // One new decision a month is plenty.
  if (ctx.events.some((e) => e.choices.length > 0)) return false;
  return ctx.month >= SURE_MONTH || stream(s.seed, 'upgrade', 'offer', ctx.month)() < CHANCE;
}

/** Month step (after events): finish an upgrade in design, or offer one. */
export function stepUpgrade(s: GameState, ctx: MonthContext): void {
  const u = s.growth.upgrade;
  if (u.status === 'building' && ctx.month >= u.readyMonth) {
    const z = normal(stream(s.seed, 'upgrade', 'uplift'));
    const uplift = Math.min(0.3, Math.max(0, UPLIFT_MEDIAN + UPLIFT_SD * z));
    // The first month's buyers give one noisy reading of the rise; the price estimate moves
    // by the same reading, so the pop-up's two figures agree.
    const estimate = refine(
      upliftPrior(),
      1 + uplift,
      UPLIFT_READING_SD,
      normal(stream(s.seed, 'upgrade', 'wtp')),
      'Upgrade buyers',
    );
    s.growth.upgrade = { ...u, status: 'done', uplift, estimate };
    s.world.wtp *= 1 + uplift;
    s.world.unitCost *= 1 + UNIT_COST_RISE;
    const k = s.knowledge;
    k.unitCost = { ...k.unitCost, median: k.unitCost.median * (1 + UNIT_COST_RISE) };
    const before = k.wtp;
    k.wtp = {
      median: before.median * estimate.median,
      sigma: Math.hypot(before.sigma, estimate.sigma),
      source: 'Upgrade buyers',
    };
    ctx.research.push({ fact: 'wtp', before, after: k.wtp });
    addFeed(s, `The ${version(s).name} upgrade is ready.`, 'good');
    ctx.events.push(raiseEvent(s, UPGRADE_READY, stream(s.seed, 'upgrade', 'ready')));
    return;
  }
  if (u.status !== 'none' || !offerDue(s, ctx)) return;
  s.offersMade.push('upgradeOffer');
  ctx.events.push(raiseEvent(s, UPGRADE_OFFER, stream(s.seed, 'upgrade', 'event', ctx.month)));
}
