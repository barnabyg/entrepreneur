/** Scripted players used to test game balance: good process should beat bad process
 * most of the time, without guaranteeing it. */

import { approvalChance, buildBusinessCase, GRANT_APPETITE } from './businessCase';
import { chooseMaterial, materialOutlook } from './design';
import { ORDER_SIZES } from './economics';
import { forecastSellingMonth } from './forecast';
import { askFamily, quitDayJob } from './funding';
import {
  blockingEvents,
  buildPrototype,
  buyResearch,
  endMonth,
  estimatedUnitCost,
  newGame,
  placeOrder,
  respond,
  runway,
  setAdBudget,
  setPrice,
} from './game';
import { applyGrant } from './grant';
import { productById } from './products';
import { percentile } from './rng';
import type { GameState } from './state';
import { taxCalendar } from './tax';

export type Strategy = (s: GameState) => GameState;

function nearestSize(units: number): number {
  let best: number = ORDER_SIZES[0];
  for (const size of ORDER_SIZES) if (size <= Math.max(units, ORDER_SIZES[0])) best = size;
  return best;
}

function answerAll(s: GameState, pick: (kind: string) => string): GameState {
  let state = s;
  for (const e of blockingEvents(state)) state = respond(state, e.id, pick(e.kind));
  return state;
}

/** The material with the best expected margin per unit, judged on estimates only. */
function bestMaterial(s: GameState): string {
  let best = '';
  let bestMargin = -Infinity;
  for (const m of productById(s.productId).materials) {
    const o = materialOutlook(s, m.id);
    const margin =
      o.wtp.median * 0.92 * (1 - o.defect.median) - o.unitCost.median - o.shipping.median;
    if (margin > bestMargin) [best, bestMargin] = [m.id, margin];
  }
  return best;
}

export const careful: Strategy = (input) => {
  let s = answerAll(input, (kind) => {
    if (kind === 'defectFound') return 'fix';
    if (kind === 'competitorCut') return 'hold';
    // Raise while there is no revenue yet, or when cash is running short.
    if (kind === 'angelOffer') {
      return input.stats.launchMonth === null || runway(input) < 12 ? 'accept' : 'decline';
    }
    if (kind === 'retailOffer') return 'accept';
    return 'decline';
  });
  if (s.ops.month === 1) {
    s = buyResearch(s, 'desk');
    s = buyResearch(s, 'survey');
    s = chooseMaterial(s, bestMaterial(s));
    s = buildPrototype(s);
  }
  // Bootstrap on the day job; family money as a cushion; go full time once funded.
  if (s.ops.cash < 5_000) s = askFamily(s);
  if (s.ops.cash > 40_000) s = quitDayJob(s);
  if (s.prototype.status === 'done') s = buyResearch(s, 'testAds');
  // Apply for the grant once the business case is strong enough to stand a good chance.
  if (approvalChance(buildBusinessCase(s), GRANT_APPETITE) >= 0.5) s = applyGrant(s);
  const k = s.knowledge;
  s = setPrice(s, Math.round(k.wtp.median * 0.92));
  const margin = s.ops.price - k.unitCost.median - s.ops.shippingPerUnit;
  s = setAdBudget(s, k.cac.median < margin * 0.8 ? 2000 : 0);

  const researched = k.cac.sigma < 0.3 && k.wtp.sigma < 0.3;
  const pipeline = s.ops.stock + s.ops.orders.reduce((n, o) => n + o.qty, 0);
  if (
    s.prototype.status === 'done' &&
    researched &&
    pipeline === 0 &&
    s.stats.launchMonth === null
  ) {
    const fc = forecastSellingMonth(s.ops, k, s.seed, 100_000, estimatedUnitCost(s, 1000));
    s = placeOrder(s, nearestSize(percentile(fc.samples, 0.5) * 2.5));
  } else if (s.stats.launchMonth !== null && s.ops.orders.length === 0) {
    const lastSold = s.history[s.history.length - 1]?.unitsSold ?? 0;
    const qty = nearestSize(lastSold * 3);
    // Keep the tax bills in the bank: a reorder must not eat the tax or VAT money.
    const taxReserve = taxCalendar(s)
      .filter((e) => e.month >= s.ops.month && e.status === 'due')
      .reduce((sum, e) => sum + Math.max(0, e.amount), 0);
    const deposit = (qty * estimatedUnitCost(s, qty)) / 2;
    if (s.ops.stock < lastSold * 2.5 && s.ops.cash - deposit >= taxReserve) s = placeOrder(s, qty);
  }
  return s;
};

export const reckless: Strategy = (input) => {
  let s = answerAll(input, (kind) => {
    if (kind === 'defectFound') return 'ignore';
    if (kind === 'competitorCut') return 'hold';
    return 'accept';
  });
  if (s.ops.month === 1) {
    s = chooseMaterial(quitDayJob(askFamily(s)), productById(s.productId).materials[0]?.id ?? '');
    s = buildPrototype(s);
  }
  s = setAdBudget(s, 3000);
  // Go big: the largest order the deposit allows.
  for (const qty of [...ORDER_SIZES].reverse()) {
    if (s.prototype.status === 'done' && s.stats.unitsOrdered === 0) s = placeOrder(s, qty);
  }
  return s;
};

export interface RunResult {
  status: GameState['status'];
  months: number;
  finalCash: number;
  luck: number | null;
}

export function play(strategy: Strategy, productId: string, seed: number): RunResult {
  let s = newGame(productId, seed);
  while (s.status === 'playing') {
    s = strategy(s);
    s = endMonth(s).state;
  }
  const lucks = s.stats.lucks;
  return {
    status: s.status,
    months: s.history.length,
    finalCash: s.ops.cash,
    luck: lucks.length ? lucks.reduce((a, b) => a + b, 0) / lucks.length : null,
  };
}

export function winRate(strategy: Strategy, productId: string, seeds: number): number {
  let wins = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    if (play(strategy, productId, seed).status === 'won') wins++;
  }
  return wins / seeds;
}
