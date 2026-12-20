/** Scripted players used to test game balance: good process should beat bad process
 * most of the time, without guaranteeing it. */

import { angelCase, canPitchAngel, pitchAngel } from './angel';
import { canFinanceTooling, EQUIPMENT_DEPOSIT, financeTooling } from './equipment';
import { approvalChance, BANK_APPETITE, buildBusinessCase, GRANT_APPETITE } from './businessCase';
import { chooseMaterial, materialOutlook } from './design';
import { OVERHEAD_SELLING, unitCostFor } from './economics';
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
import { setAutoReorder } from './autoReorder';
import { applyBankLoan } from './bank';
import {
  chooseMethod,
  commissionTooling,
  leadTime,
  methodOutlook,
  orderSizes,
  refinePrototype,
  toolingDue,
} from './manufacturing';
import { applyGrant } from './grant';
import { productById } from './products';
import { percentile } from './rng';
import { recentSales } from './growth';
import { founderScore } from './score';
import type { GameEvent, GameState } from './state';
import { taxCalendar } from './tax';
import { PRICE_SHARE_OF_WTP } from './upgrade';

export type Strategy = (s: GameState) => GameState;

function nearestSize(sizes: readonly number[], units: number): number {
  let best = sizes[0] ?? 0;
  for (const size of sizes) if (size <= Math.max(units, best)) best = size;
  return best;
}

/** Make about `units` the cheapest way the cash allows, judged on estimates. Pays for
 * tooling when it beats the alternatives and there is cash to spare, and meanwhile orders from
 * whichever maker can deliver now. */
function makeAbout(input: GameState, units: number, keep = 0): GameState {
  let s = input;
  const reserve = Math.max(5_000, keep);
  const options = productById(s.productId).methods.flatMap((m) => {
    const qty = nearestSize(m.sizes, units);
    if (qty > units * 2) return []; // Never order far more than you can sell.
    const o = methodOutlook(s, m.id);
    const tooling = toolingDue(s, m.id);
    const stockCost = qty * unitCostFor(qty, o.unitCost.median);
    const t = s.design.tooling;
    const ready = m.toolingCost === 0 || (t.method === m.id && t.status === 'done');
    const perUnit = (tooling + stockCost) / qty + o.defect.median * s.ops.price;
    return [{ id: m.id, qty, tooling, stockCost, ready, perUnit }];
  });
  const cheapest = <T extends { perUnit: number }>(list: T[]) =>
    list.reduce<T | null>((a, b) => (a && a.perUnit <= b.perUnit ? a : b), null);
  // Equipment finance turns the tooling bill into a deposit, when the lender backs the case.
  const financeable = (id: string) => canFinanceTooling(chooseMethod(s, id)) === null;
  const upFront = (o: (typeof options)[number]) =>
    o.tooling > 0 && s.ops.cash - reserve < o.tooling + o.stockCost / 2 && financeable(o.id)
      ? o.tooling * EQUIPMENT_DEPOSIT
      : o.tooling;
  const best = cheapest(
    options.filter((o) => upFront(o) + o.stockCost / 2 <= s.ops.cash - reserve),
  );
  const now = cheapest(options.filter((o) => o.ready && o.stockCost / 2 <= s.ops.cash - reserve));
  // One mould per run: a second would scrap the first.
  const tooled = s.design.tooling.status !== 'none';
  if (
    best &&
    !tooled &&
    best.tooling > 0 &&
    s.ops.cash - upFront(best) - (now?.stockCost ?? 0) >= reserve * 2
  ) {
    s =
      upFront(best) < best.tooling
        ? financeTooling(chooseMethod(s, best.id))
        : commissionTooling(chooseMethod(s, best.id));
  }
  if (now) s = placeOrder(chooseMethod(s, now.id), now.qty);
  return s;
}

function answerAll(s: GameState, pick: (kind: string, e: GameEvent) => string): GameState {
  let state = s;
  for (const e of blockingEvents(state)) state = respond(state, e.id, pick(e.kind, e));
  return state;
}

/** Pay the family back at once if the cash allows (the lump sum is offered and instalments are
 * not, so it leaves a safe buffer), otherwise in instalments. */
function familyAnswer(e: GameEvent): string {
  const ids = e.choices.map((c) => c.id);
  return ids.includes('instalments') ? 'instalments' : 'payNow';
}

/** The material with the best expected margin per unit, judged on estimates only. */
function bestMaterial(s: GameState): string {
  let best = '';
  let bestMargin = -Infinity;
  for (const m of productById(s.productId).materials) {
    const o = materialOutlook(s, m.id);
    const margin =
      o.wtp.median * PRICE_SHARE_OF_WTP * (1 - o.defect.median) -
      o.unitCost.median -
      o.shipping.median;
    if (margin > bestMargin) [best, bestMargin] = [m.id, margin];
  }
  return best;
}

/** Units a month the shop should sell with plenty of stock, judged on estimates. */
function likelySales(s: GameState): number {
  const fc = forecastSellingMonth(
    s.ops,
    s.knowledge,
    s.seed,
    100_000,
    estimatedUnitCost(s, 1000),
    60,
  );
  // What the shop actually sold lately is evidence too: estimates lag a run of good months.
  const recent = Math.max(0, ...s.history.slice(-3).map((h) => h.unitsSold));
  return Math.max(percentile(fc.samples, 0.5), recent);
}

/** Tax and VAT already due or estimated: money that is not the company's to spend. */
function taxReserve(s: GameState): number {
  return taxCalendar(s)
    .filter((e) => e.month >= s.ops.month && e.status === 'due')
    .reduce((sum, e) => sum + Math.max(0, e.amount), 0);
}

/** Average operating profit over the last three months. */
function recentProfit(s: GameState): number {
  const recent = s.history.slice(-3);
  return recent.reduce((sum, h) => sum + h.operatingProfit, 0) / Math.max(1, recent.length);
}

/** Ask the bank only with a case it is likely to back. */
function borrowIfSound(s: GameState): GameState {
  return approvalChance(buildBusinessCase(s), BANK_APPETITE) >= 0.5 ? applyBankLoan(s) : s;
}

/** How the careful player treats Marta: pitch on need (the default), pitch whenever she will
 * listen and take any offer, or never pitch. */
export type AngelPolicy = 'onNeed' | 'accept' | 'decline';

/** Whether Marta's money would pay on the bot's own numbers: a mould it cannot otherwise fund
 * with cash to spare, or a runway too short for the reorders to come. */
function angelPays(s: GameState): boolean {
  const mould =
    s.design.tooling.status === 'none' &&
    productById(s.productId).methods.some(
      (m) => m.toolingCost > 0 && s.ops.cash < toolingDue(s, m.id) + 2 * OVERHEAD_SELLING,
    );
  return mould || runway(s) < 12;
}

/** Pitch Marta when the policy says so: on need only with at least an even chance. */
function maybePitch(s: GameState, angel: AngelPolicy): GameState {
  if (angel === 'decline' || canPitchAngel(s) !== null) return s;
  if (angel === 'accept') return pitchAngel(s);
  return angelPays(s) && angelCase(s).chance >= 0.5 ? pitchAngel(s) : s;
}

/**
 * The careful player. With `autopilot`, after launch it leaves restocking to auto-reorder
 * (the order dialog's default: cover under lead time + 1 months) and never reorders by hand.
 */
function carefulPlay(
  input: GameState,
  autopilot: boolean,
  angel: AngelPolicy = 'onNeed',
): GameState {
  let s = answerAll(input, (kind, e) => {
    if (kind === 'defectFound') return 'fix';
    // An upgrade only pays with the sales and the months to earn it back, and spare cash.
    if (kind === 'upgradeOffer') {
      const units = recentSales(input) * (e.data.monthsToSell ?? 0);
      const spare = input.ops.cash - (e.data.cost ?? 0) - taxReserve(input) - 2 * OVERHEAD_SELLING;
      return units > 1.5 * (e.data.breakEvenUnits ?? Infinity) && spare > 0 ? 'accept' : 'decline';
    }
    // A hire must bring clearly more margin than the wage, on the bot's own estimates.
    if (kind === 'helperOffer') {
      const pays = (e.data.extraUnits ?? 0) > 1.3 * (e.data.breakEvenUnits ?? Infinity);
      return pays && (e.data.monthsLeft ?? 0) >= 8 ? 'accept' : 'decline';
    }
    // List only if the new shoppers' margin clearly beats the fees on all sales through it.
    if (kind === 'marketplaceOffer') {
      const pays = (e.data.extraMargin ?? 0) > 1.2 * (e.data.fees ?? Infinity);
      const spare = input.ops.cash - (e.data.setup ?? 0) - taxReserve(input) - 2 * OVERHEAD_SELLING;
      return pays && spare > 0 && (e.data.monthsLeft ?? 0) >= 6 ? 'accept' : 'decline';
    }
    if (kind === 'competitorCut') return 'hold';
    // Marta only offers after a pitch, and the bot pitches only when it wants her money.
    if (kind === 'angelOffer') return angel === 'decline' ? 'decline' : 'accept';
    if (kind === 'retailOffer') return 'accept';
    if (kind === 'familyRepay') return familyAnswer(e);
    // It only applies when the case is sound and the money is needed.
    if (kind === 'bankOffer') return 'accept';
    // Short of cash for a tax bill: instalments beat being wound up.
    if (kind === 'taxPlan') return 'accept';
    return 'decline';
  });
  if (s.ops.month === 1) {
    s = buyResearch(s, 'desk');
    s = buyResearch(s, 'survey');
  }
  // Pick the material once the survey says what people pay, then prototype it.
  if (s.design.material === null && s.knowledge.wtp.source === 'Customer survey') {
    s = buildPrototype(chooseMaterial(s, bestMaterial(s)));
  }
  // Bootstrap on the day job; family money as a cushion; go full time once funded.
  if (s.ops.cash < 5_000) s = askFamily(s);
  if (s.ops.cash > 40_000) s = quitDayJob(s);
  if (s.prototype.status === 'done') s = buyResearch(s, 'testAds');
  // Test again before tooling up when too many units look likely to break.
  if (s.knowledge.defect.median > 0.05 && s.ops.cash > 15_000) s = refinePrototype(s);
  // Apply for the grant once the business case is strong enough to stand a good chance.
  if (approvalChance(buildBusinessCase(s), GRANT_APPETITE) >= 0.5) s = applyGrant(s);
  const k = s.knowledge;
  s = setPrice(s, Math.round(k.wtp.median * PRICE_SHARE_OF_WTP));
  // Judge ads on the price after VAT: once registered, a sixth of the price is not yours.
  const netPrice = s.ops.price / (1 + s.ops.vatRate);
  const margin = netPrice * (1 - k.defect.median) - k.unitCost.median - s.ops.shippingPerUnit;
  s = setAdBudget(s, k.cac.median < margin * 0.8 ? 2000 : 0);

  const researched = k.cac.sigma < 0.3 && k.wtp.sigma < 0.3;
  const onOrder = s.ops.orders.reduce((n, o) => n + o.qty, 0);
  if (s.stats.launchMonth === null) {
    if (s.prototype.status === 'done' && researched && s.ops.stock + onOrder === 0) {
      s = makeAbout(s, likelySales(s) * 2.5);
      if (s.ops.orders.length === 0) s = borrowIfSound(s);
    }
  } else if (autopilot) {
    // Switch to the mould once it is cut, and keep the batch sized to about three months.
    const t = s.design.tooling;
    if (t.status === 'done' && t.method && s.design.method !== t.method) {
      s = chooseMethod(s, t.method);
    }
    const qty = nearestSize(orderSizes(s), likelySales(s) * 3);
    const belowMonths = leadTime(s) + 1;
    const a = s.growth.autoReorder;
    if (a?.qty !== qty || a.belowMonths !== belowMonths) {
      s = setAutoReorder(s, { qty, belowMonths });
    }
  } else {
    // Reorder before the shelf is empty: cover the factory's lead time and a little more.
    const monthly = likelySales(s);
    const lead = leadTime(s);
    const covered = s.ops.stock + onOrder;
    if (covered < monthly * (lead + 1)) {
      const orders = s.ops.orders.length;
      s = makeAbout(
        s,
        Math.max(monthly * 2, monthly * (lead + 2) - covered),
        taxReserve(s) + 2 * OVERHEAD_SELLING,
      );
      // Short of cash for the reorder: borrow only once the shop pays its way.
      if (s.ops.orders.length === orders && recentProfit(s) > 0) s = borrowIfSound(s);
    }
  }
  return maybePitch(s, angel);
}

export const careful: Strategy = (s) => carefulPlay(s, false);
/** The careful player who turns auto-reorder on at launch and leaves restocking to it. */
export const carefulOnAutopilot: Strategy = (s) => carefulPlay(s, true);
/** Careful play that pitches Marta whenever she will listen and takes any offer, targets and all. */
export const alwaysAcceptAngel: Strategy = (s) => carefulPlay(s, false, 'accept');
/** Careful play that never pitches Marta. */
export const alwaysDeclineAngel: Strategy = (s) => carefulPlay(s, false, 'decline');

export const reckless: Strategy = (input) => {
  let s = answerAll(input, (kind, e) => {
    if (kind === 'defectFound') return 'ignore';
    if (kind === 'familyRepay') return familyAnswer(e);
    if (kind === 'competitorCut') return 'hold';
    return 'accept';
  });
  if (s.ops.month === 1) {
    s = chooseMaterial(quitDayJob(askFamily(s)), productById(s.productId).materials[0]?.id ?? '');
    s = buildPrototype(chooseMethod(s, 'injection'));
  }
  // Cheap units, so cut the mould the moment it can, on gut feeling.
  if (s.design.tooling.status === 'none') s = commissionTooling(chooseMethod(s, 'injection'));
  if (s.design.tooling.status === 'done') s = chooseMethod(s, 'injection');
  s = setAdBudget(s, 3000);
  // Borrow whenever the bank might say yes; the guarantee is tomorrow's problem.
  s = applyBankLoan(s);
  // Can't wait for the mould, or can't afford one: rush the biggest workshop batch instead.
  if (s.prototype.status === 'done' && s.design.tooling.status === 'none') {
    s = chooseMethod(s, 'smallBatch');
  }
  // Go big: the first batch is the largest the deposit allows. After that, more stock means
  // more sales: order the maker's biggest batch whenever the cash covers the deposit, and
  // never mind the stock already on the shelf or the tax bills to come.
  if (s.ops.orders.length === 0 && s.prototype.status === 'done') {
    const sizes = [...orderSizes(s)].reverse();
    for (const qty of s.stats.unitsOrdered === 0 ? sizes : sizes.slice(0, 1)) {
      if (s.ops.orders.length === 0) s = placeOrder(s, qty);
    }
  }
  return s;
};

export interface RunResult {
  status: GameState['status'];
  months: number;
  finalCash: number;
  luck: number | null;
  /** The founder's share of the company value at the end. */
  score: number;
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
    score: founderScore(s),
  };
}

export function winRate(strategy: Strategy, productId: string, seeds: number): number {
  let wins = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    if (play(strategy, productId, seed).status === 'won') wins++;
  }
  return wins / seeds;
}
