/**
 * The one-page business case that funders (the grant panel, later the bank) judge. It is
 * built from the player's estimates and plan only, never from the hidden truth, and scored
 * on how precise those estimates are: research pays twice.
 */

import { expectedDemand, OVERHEAD_SELLING, unitCostFor, type Facts } from './economics';
import { PROTOTYPE_COST } from './game';
import { confidence, range90, type Confidence } from './knowledge';
import { FACT_LABELS, type FactId } from './products';
import type { GameState } from './state';
import { defaultOrderSize, unitEconomics } from './unitEconomics';

/** Months of selling costs the case asks to have covered. */
export const CASE_RUNWAY_MONTHS = 3;

/** The assumptions a funder reads, and how much each counts towards precision. */
const WEIGHTS: Record<Exclude<FactId, 'defect'>, number> = {
  wtp: 0.3,
  market: 0.25,
  cac: 0.25,
  unitCost: 0.2,
};

/** Sources with no evidence behind them: a funder treats them as guesses. */
const UNTESTED = ['Gut feeling', 'Design estimate'];

/** Plain-words concern per assumption while it rests on gut feeling. */
const GUT_CONCERN: Record<keyof typeof WEIGHTS, { concern: string; fix: string }> = {
  wtp: {
    concern: 'Your price is a gut feeling: nobody has asked customers what they would pay.',
    fix: 'Run a customer survey.',
  },
  market: {
    concern: 'The market size is a guess with nothing behind it.',
    fix: 'Do some desk research.',
  },
  cac: {
    concern: 'You do not know what it costs to win a customer.',
    fix: 'Run test ads once you have a prototype.',
  },
  unitCost: {
    concern: 'The unit cost is a guess: there is no factory quote yet.',
    fix: 'Build a prototype to get a real quote.',
  },
};

export interface Assumption {
  fact: FactId;
  label: string;
  median: number;
  range: [number, number];
  source: string;
  confidence: Confidence;
  /** 0 (pure guess) to 1 (solid evidence). */
  precision: number;
  /** How much this assumption counts, 0..1. */
  weight: number;
  weak: boolean;
  /** Plain words for a weak assumption, empty otherwise. */
  concern: string;
  fix: string;
}

export interface BusinessCase {
  month: number;
  price: number;
  adBudget: number;
  unitsPerMonth: number;
  revenueYear: number;
  unitCost: number;
  /** Profit per unit after VAT, refunds, factory and shipping, before ads and overhead. */
  unitMargin: number;
  monthlyProfit: number;
  /** The first factory batch the case budgets for: the chosen maker's default order size at
   * that size's estimated price. Nothing once a batch has been ordered. */
  firstBatch: { units: number; cost: number };
  /** Cash still to find for the prototype, first batch and a few months of selling. */
  cashNeed: number;
  assumptions: Assumption[];
  /** Weighted precision of the assumptions, 0..1. */
  precision: number;
}

/** How a funder turns precision into a yes: `floor` for pure guesswork, up to `ceiling`. */
export interface Appetite {
  floor: number;
  ceiling: number;
  /** Above 1, middling evidence counts for less. */
  curve: number;
}

export const GRANT_APPETITE: Appetite = { floor: 0.05, ceiling: 0.85, curve: 1.5 };
/** Banks barely touch guesswork, but lend readily against a well-evidenced plan. */
export const BANK_APPETITE: Appetite = { floor: 0.02, ceiling: 0.9, curve: 2.5 };

/** A plan that loses money on every unit is cut to this share of its chance. */
const LOSS_PENALTY = 0.3;

function precisionOf(sigma: number, gut: boolean): number {
  const p = Math.min(1, Math.max(0, (0.6 - sigma) / 0.5));
  return gut ? Math.min(p, 0.1) : p;
}

export function buildBusinessCase(s: GameState): BusinessCase {
  const k = s.knowledge;
  const assumptions: Assumption[] = (Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).map(
    (fact) => {
      const e = k[fact];
      const gut = UNTESTED.includes(e.source);
      const conf = confidence(e);
      const weak = gut || conf === 'guess';
      const words = gut
        ? GUT_CONCERN[fact]
        : weak
          ? { concern: `${FACT_LABELS[fact]} is still a wide guess.`, fix: GUT_CONCERN[fact].fix }
          : { concern: '', fix: '' };
      return {
        fact,
        label: FACT_LABELS[fact],
        median: e.median,
        range: range90(e),
        source: e.source,
        confidence: conf,
        precision: precisionOf(e.sigma, gut),
        weight: WEIGHTS[fact],
        weak,
        ...words,
      };
    },
  );
  const precision = assumptions.reduce((sum, a) => sum + a.precision * a.weight, 0);

  // Plan-level numbers from the estimates' medians, as if selling from a standing start.
  const facts: Facts = {
    wtp: k.wtp.median,
    market: k.market.median,
    cac: k.cac.median,
    unitCost: k.unitCost.median,
    defect: k.defect.median,
  };
  const ops = s.ops;
  const demand = expectedDemand(
    { ...ops, cumulativeSold: 0, retailActive: false, modifiers: [], reputation: 4 },
    facts,
  );
  const unitsPerMonth = Math.round(demand.web);
  // The same per-unit figures as the price panel: one factory cost for the stock in question.
  const unit = unitEconomics(s, facts.defect);
  const unitCost = unit.factory;
  const unitMargin = unit.margin;
  const monthlyProfit = unitsPerMonth * unitMargin - ops.adBudget - OVERHEAD_SELLING;
  const prototype = s.prototype.status === 'none' ? PROTOTYPE_COST : 0;
  // A size the maker actually takes, priced at that size, like the order dialog's default.
  const batchUnits = s.stats.unitsOrdered > 0 ? 0 : defaultOrderSize(s);
  const firstBatch = {
    units: batchUnits,
    cost: batchUnits > 0 ? batchUnits * unitCostFor(batchUnits, k.unitCost.median) : 0,
  };
  const selling = CASE_RUNWAY_MONTHS * Math.max(0, -monthlyProfit);
  const cashNeed = Math.max(0, Math.round(prototype + firstBatch.cost + selling - ops.cash));

  return {
    month: ops.month,
    price: ops.price,
    adBudget: ops.adBudget,
    unitsPerMonth,
    revenueYear: unitsPerMonth * 12 * ops.price,
    unitCost,
    unitMargin,
    monthlyProfit,
    firstBatch,
    cashNeed,
    assumptions,
    precision,
  };
}

/** The chance a funder with this appetite says yes to this case. */
export function approvalChance(c: BusinessCase, appetite: Appetite): number {
  const chance =
    appetite.floor + (appetite.ceiling - appetite.floor) * c.precision ** appetite.curve;
  return c.unitMargin > 0 ? chance : chance * LOSS_PENALTY;
}

/** What a funder would write in a rejection letter, in plain words. Strongest first. */
export function caseConcerns(c: BusinessCase): string[] {
  const concerns: string[] = [];
  if (c.unitMargin <= 0) {
    concerns.push('On your own numbers you lose money on every unit sold.');
  }
  for (const a of [...c.assumptions].sort((x, y) => y.weight - x.weight)) {
    if (a.weak) concerns.push(`${a.concern} ${a.fix}`);
  }
  return concerns;
}
