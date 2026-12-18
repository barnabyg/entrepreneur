/**
 * Manufacturing: how the product is made. Each method shifts the hidden unit cost and defect
 * rate on top of the material, and sets tooling, lead time, order sizes and customs risk.
 *
 * Like materials, a method choice applies its effect to `s.world` as a ratio against the
 * previous method, so edits other systems made to the truth survive a change. The mould (or
 * the overseas factory's tooling) is paid up front, takes a while to make, and fits one
 * design: changing the material afterwards scraps it (see `chooseMaterial`).
 */

import { moveCash } from './cashflow';
import { gbp } from './format';
import { ORDER_LEAD_TIME, unitCostFor, type Order } from './economics';
import { raiseEvent, variant, type EventDef } from './events';
import { stageMonths } from './pace';
import { drawTruth, range90, refine, type Estimate } from './knowledge';
import {
  clampDefect,
  productById,
  type MethodDef,
  type MethodFact,
  type ProductDef,
} from './products';
import { normal, stream } from './rng';
import { addFeed, type GameState } from './state';
import type { MonthContext } from './systems';

/** A second prototype round: more testing and fixes before committing to tooling. */
export const REFINE_COST = 4_000;
export const REFINE_MONTHS = 1;

const METHOD_FACTS: readonly MethodFact[] = ['unitCost', 'defect'];
const NEUTRAL: Record<MethodFact, number> = { unitCost: 1, defect: 1 };
const NO_EFFECT = { median: 1, sigma: 0 };

export function methodById(product: ProductDef, id: string): MethodDef | undefined {
  return product.methods.find((m) => m.id === id);
}

export function chosenMethod(s: GameState): MethodDef | null {
  if (s.design.method === null) return null;
  return methodById(productById(s.productId), s.design.method) ?? null;
}

/** Hidden multipliers for one method, from its own stream: same seed, same choice, same truth. */
export function methodTruth(s: GameState, method: MethodDef): Record<MethodFact, number> {
  return drawTruth(
    method.effects,
    METHOD_FACTS,
    s.seed,
    'design',
    s.productId,
    'method',
    method.id,
  );
}

/**
 * What the player expects unit cost and defects to be with a method: today's estimate with
 * the current method's expected effect swapped for this one's, widened by its uncertainty.
 */
export function methodOutlook(s: GameState, methodId: string): Record<MethodFact, Estimate> {
  const method = methodById(productById(s.productId), methodId);
  if (!method) throw new Error(`Unknown method ${methodId}`);
  const current = chosenMethod(s);
  const k = s.knowledge;
  if (current?.id === method.id) return { unitCost: k.unitCost, defect: k.defect };
  const out = {} as Record<MethodFact, Estimate>;
  for (const fact of METHOD_FACTS) {
    const now = k[fact];
    const old = current?.effects[fact] ?? NO_EFFECT;
    const fx = method.effects[fact];
    const base = Math.max(0, now.sigma ** 2 - old.sigma ** 2);
    out[fact] = {
      median: (now.median / old.median) * fx.median,
      sigma: Math.sqrt(base + fx.sigma ** 2),
      source: now.source,
    };
  }
  return out;
}

export function canChooseMethod(s: GameState, methodId: string): string | null {
  if (!methodById(productById(s.productId), methodId)) return 'Unknown method';
  if (s.design.material === null) return 'Choose a material first';
  if (s.design.method === methodId) return 'Already your method';
  return null;
}

/** Switch how the product is made. Free; tooling, if the method needs it, is a separate step.
 * With a finished prototype the new maker sends a quote, so the unit cost is known closely. */
export function chooseMethod(state: GameState, methodId: string): GameState {
  if (canChooseMethod(state, methodId)) return state;
  const s = structuredClone(state);
  const method = methodById(productById(s.productId), methodId);
  if (!method) return state;
  const outlook = methodOutlook(s, methodId);
  const previous = chosenMethod(s);
  const before = previous ? methodTruth(s, previous) : NEUTRAL;
  const after = methodTruth(s, method);
  s.world.unitCost *= after.unitCost / before.unitCost;
  s.world.defect = clampDefect(s.world.defect * (after.defect / before.defect));
  s.knowledge.unitCost = outlook.unitCost;
  s.knowledge.defect = outlook.defect;
  if (s.prototype.status === 'done') {
    s.knowledge.unitCost = refine(
      outlook.unitCost,
      s.world.unitCost,
      0.05,
      normal(stream(s.seed, 'manufacturing', 'quote', method.id)),
      `${method.name} quote`,
    );
  }
  s.design.method = method.id;
  noteQuote(s, method);
  addFeed(s, `Manufacturing: ${method.name.toLowerCase()}.`);
  return s;
}

/** Tooling still to pay for before ordering with a method: 0 when none is needed or it is made. */
export function toolingDue(s: GameState, methodId: string): number {
  const method = methodById(productById(s.productId), methodId);
  if (!method) return 0;
  const t = s.design.tooling;
  if (t.method === method.id && t.status !== 'none') return 0;
  return method.toolingCost;
}

export function toolingReady(s: GameState): boolean {
  const method = chosenMethod(s);
  if (!method) return false;
  if (method.toolingCost === 0) return true;
  return s.design.tooling.method === method.id && s.design.tooling.status === 'done';
}

export function canCommissionTooling(s: GameState): string | null {
  const method = chosenMethod(s);
  if (!method) return 'Choose how it is made first';
  if (method.toolingCost === 0) return 'No tooling needed';
  // Test the design before cutting steel: a mould fixes it for good.
  if (s.prototype.status !== 'done') return 'Needs a finished prototype';
  const t = s.design.tooling;
  if (t.method === method.id && t.status === 'building') return 'The mould is being made';
  if (t.method === method.id && t.status === 'done') return 'The mould is ready';
  if (s.ops.cash < method.toolingCost) return 'Not enough cash';
  return null;
}

/** Pay for the mould now. It is cut for the current design and ready after a few months. */
export function commissionTooling(state: GameState): GameState {
  if (canCommissionTooling(state)) return state;
  const s = structuredClone(state);
  const method = chosenMethod(s);
  if (!method) return state;
  const scrapped = s.design.tooling.status === 'done';
  moveCash(s, 'development', -method.toolingCost);
  s.ledger.prototype += method.toolingCost;
  s.design.toolingBought++;
  s.design.firstTooling ??= {
    month: s.ops.month,
    cost: method.toolingCost,
    demandUntested: demandUntested(s),
  };
  const readyMonth = s.ops.month + method.toolingMonths - 1;
  s.design.tooling = { status: 'building', method: method.id, readyMonth };
  addFeed(
    s,
    `Paid ${gbp(method.toolingCost)} for the ${toolingName(method)}. Ready at the end of month ${readyMonth}.${scrapped ? ' The old one is scrap.' : ''}`,
  );
  return s;
}

/** No sales yet, and what customers pay, how many there are or what they cost is a guess. */
function demandUntested(s: GameState): boolean {
  const k = s.knowledge;
  return s.stats.unitsSold === 0 && Math.max(k.wtp.sigma, k.market.sigma, k.cac.sigma) > 0.3;
}

export function toolingName(method: MethodDef): string {
  return method.id === 'overseas' ? 'factory tooling' : 'mould';
}

export function canRefinePrototype(s: GameState): string | null {
  if (s.prototype.status !== 'done') return 'Needs a finished prototype';
  if (s.design.iterations > 0) return 'Already refined once';
  if (s.design.tooling.status !== 'none') return 'Tooling is already cut for this design';
  if (s.stats.unitsOrdered > 0) return 'Already in production';
  if (s.ops.cash < REFINE_COST) return 'Not enough cash';
  return null;
}

/** A second prototype round. Testing finds weak points and fixes them, so fewer units break. */
export function refinePrototype(state: GameState): GameState {
  if (canRefinePrototype(state)) return state;
  const s = structuredClone(state);
  moveCash(s, 'development', -REFINE_COST);
  s.ledger.prototype += REFINE_COST;
  s.design.iterations++;
  const z = normal(stream(s.seed, 'design', s.productId, 'iteration'));
  const cut = Math.min(0.9, 0.55 * Math.exp(0.25 * z));
  s.world.defect = clampDefect(s.world.defect * cut);
  s.prototype = {
    status: 'building',
    readyMonth: s.ops.month + stageMonths(s, REFINE_MONTHS) - 1,
    iterating: true,
  };
  addFeed(s, 'Second prototype round under way: testing to destruction, then fixing.');
  return s;
}

/** Order sizes the chosen maker accepts. Quoted up front: a known fact. */
export function orderSizes(s: GameState): readonly number[] {
  return chosenMethod(s)?.sizes ?? [];
}

/** Log-space spread of a run's true customs risk around the method's typical risk. */
export const CUSTOMS_SIGMA = 0.5;

/** The hidden truth about a maker's logistics this run: real lead time and customs risk. */
export function methodLogistics(
  s: GameState,
  methodId: string,
): { leadTime: number; customsRisk: number } {
  const method = methodById(productById(s.productId), methodId);
  if (!method) return { leadTime: ORDER_LEAD_TIME, customsRisk: 0 };
  const rng = stream(s.seed, 'manufacturing', 'logistics', s.productId, method.id);
  const slip = rng() < method.leadTimeSlip ? 1 : 0;
  const customsRisk = method.customsRisk * Math.exp(CUSTOMS_SIGMA * normal(rng));
  return { leadTime: method.leadTime + slip, customsRisk: Math.min(0.6, customsRisk) };
}

/** Months from order to delivery with the chosen maker: the truth, which orders follow. */
export function leadTime(s: GameState): number {
  const method = chosenMethod(s);
  return method ? methodLogistics(s, method.id).leadTime : ORDER_LEAD_TIME;
}

/** What the player knows of a maker's lead time: exact once it has quoted, else a range. */
export function leadTimeOutlook(
  s: GameState,
  methodId: string,
): { low: number; high: number; known: boolean } {
  const method = methodById(productById(s.productId), methodId);
  if (!method) return { low: ORDER_LEAD_TIME, high: ORDER_LEAD_TIME, known: false };
  if (s.design.quoted.includes(method.id)) {
    const truth = methodLogistics(s, method.id).leadTime;
    return { low: truth, high: truth, known: true };
  }
  return { low: method.leadTime, high: method.leadTime + 1, known: false };
}

/** The player's estimate of a maker's monthly customs risk. Each shipment received narrows it
 * towards the truth; makers with no customs exposure are known to have none. */
export function customsOutlook(s: GameState, methodId: string): Estimate {
  const method = methodById(productById(s.productId), methodId);
  if (!method || method.customsRisk <= 0) return { median: 0, sigma: 0, source: 'No customs' };
  const seen = s.design.shipments[method.id] ?? 0;
  if (seen === 0)
    return { median: method.customsRisk, sigma: CUSTOMS_SIGMA, source: 'Industry figures' };
  const sigma = CUSTOMS_SIGMA * 0.6 ** seen;
  const z = normal(stream(s.seed, 'manufacturing', 'customsEstimate', method.id));
  const truth = methodLogistics(s, method.id).customsRisk;
  return { median: truth * Math.exp(sigma * z), sigma, source: 'Your shipments' };
}

/** A maker quotes once there is a prototype to quote on: its lead time is then known. */
function noteQuote(s: GameState, method: MethodDef): void {
  if (s.prototype.status === 'done' && !s.design.quoted.includes(method.id)) {
    s.design.quoted.push(method.id);
  }
}

/** Why the maker cannot take an order yet, or null. Size and cash checks are `canOrder`'s. */
export function manufacturingBlock(s: GameState): string | null {
  const method = chosenMethod(s);
  if (!method) return 'Choose how it is made';
  if (toolingReady(s)) return null;
  const t = s.design.tooling;
  if (t.method === method.id && t.status === 'building') return 'The mould is still being made';
  return `Pay for the ${toolingName(method)} first`;
}

export const CUSTOMS_HOLD: EventDef = {
  kind: 'customsHold',
  weight: () => 0,
  create: (s) => ({
    ...variant(s, 'customsHold', [
      {
        title: 'Container held at the port',
        body: 'Customs opened your container from the overseas factory for inspection. Your stock lands a month late.',
      },
      {
        title: 'Customs want more paperwork',
        body: 'The import declaration for your container was queried. Your stock lands a month late.',
      },
      {
        title: 'Your container was picked for a search',
        body: 'Border officers are checking every box in it by hand. Your stock lands a month late.',
      },
    ]),
    character: 'factory',
    tone: 'bad',
    tier: 'inbox',
    choices: [],
    data: {},
    luck: 'unlucky',
  }),
  onCreate: delayCustomsOrders,
};

/** This run's true monthly customs risk for an order, from the maker it came from. Small
 * batches and moulded parts are made at home, so they are never held. */
function orderCustomsRisk(s: GameState, order: Order): number {
  return order.method ? methodLogistics(s, order.method).customsRisk : 0;
}

/** Orders on the way that cross a border, so customs or a port can hold them up. */
export function customsExposedOrders(s: GameState): Order[] {
  return s.ops.orders.filter((o) => orderCustomsRisk(s, o) > 0);
}

/** Hold every order on the way that crosses a border for a month; home-made ones are untouched. */
export function delayCustomsOrders(s: GameState): void {
  for (const order of customsExposedOrders(s)) order.arrivesMonth += 1;
}

/** Month step (after events): long sea freight adds its own customs risk. */
export function stepCustoms(s: GameState, ctx: MonthContext): void {
  const risk = Math.max(0, ...customsExposedOrders(s).map((o) => orderCustomsRisk(s, o)));
  if (risk <= 0) return;
  if (ctx.events.some((e) => e.kind === 'customsDelay')) return;
  const rng = stream(s.seed, 'manufacturing', 'customs', ctx.month);
  if (rng() >= risk) return;
  ctx.events.push(raiseEvent(s, CUSTOMS_HOLD, rng));
}

/** The Manufacturing stage is done when the maker could take an order. */
export function manufacturingDone(s: GameState): boolean {
  return toolingReady(s);
}

export interface CostPoint {
  qty: number;
  /** Total cost of the order plus any tooling still to buy, at the low/mid/high estimate. */
  low: number;
  mid: number;
  high: number;
  /** Whether this maker takes orders of this size. Other sizes are shown for comparison. */
  allowed: boolean;
}

/** Order sizes plotted on the cost chart. */
export const CURVE_SIZES = [100, 250, 500, 1000, 2500, 5000, 10000] as const;

/**
 * Total cost against order size for a method, from the player's estimates (never the
 * truth): tooling still to pay plus units at the estimated unit cost with volume discount.
 */
export function costCurve(s: GameState, methodId: string): CostPoint[] {
  const method = methodById(productById(s.productId), methodId);
  if (!method) return [];
  const est = methodOutlook(s, methodId).unitCost;
  const [lo, hi] = range90(est);
  const tooling = toolingDue(s, methodId);
  return CURVE_SIZES.map((qty) => ({
    qty,
    low: tooling + qty * unitCostFor(qty, lo),
    mid: tooling + qty * unitCostFor(qty, est.median),
    high: tooling + qty * unitCostFor(qty, hi),
    allowed: method.sizes.includes(qty),
  }));
}

export const TOOLING_READY: EventDef = {
  kind: 'toolingReady',
  weight: () => 0,
  create: (s) => {
    const method = chosenMethod(s);
    const overseas = method?.id === 'overseas';
    return {
      title: overseas ? 'The factory tooling is ready' : 'Your mould is ready',
      body: overseas
        ? 'The factory sent photos of the first test shots off the line. You can order a full production run.'
        : 'The toolmaker pulled the first parts from the steel mould this morning. Every unit from now on comes out the same, and cheap.',
      character: 'factory',
      tone: 'good',
      tier: 'modal',
      choices: [],
      data: { cost: method?.toolingCost ?? 0, leadTime: leadTime(s) },
      luck: null,
    };
  },
};

/** Month step (after builds): tooling and refinement rounds finish. */
export function stepManufacturing(s: GameState, ctx: MonthContext): void {
  const method = chosenMethod(s);
  if (method) {
    noteQuote(s, method);
    if (ctx.core.arrivedUnits > 0) {
      s.design.shipments[method.id] = (s.design.shipments[method.id] ?? 0) + 1;
    }
  }
  const t = s.design.tooling;
  if (t.status === 'building' && ctx.month >= t.readyMonth) {
    t.status = 'done';
    ctx.events.push(
      raiseEvent(s, TOOLING_READY, stream(s.seed, 'manufacturing', 'tooling', ctx.month)),
    );
  }
  if (s.prototype.iterating && s.prototype.status === 'done') {
    s.prototype.iterating = false;
    const before = s.knowledge.defect;
    s.knowledge.defect = refine(
      before,
      s.world.defect,
      0.3,
      normal(stream(s.seed, 'manufacturing', 'iteration', 'defect')),
      'Second prototype',
    );
    ctx.research.push({ fact: 'defect', before, after: s.knowledge.defect });
    addFeed(s, 'The refined prototype is sturdier. Fewer units should break.', 'good');
  }
}

/** Mentor: how to make it, before the first order. */
export function manufacturingTip(s: GameState): string | null {
  const method = chosenMethod(s);
  if (!method) {
    return 'Decide how it is made. A small batch tests demand without a mould; a mould only pays off over thousands of units.';
  }
  if (toolingReady(s)) return null;
  if (s.design.tooling.method === method.id && s.design.tooling.status === 'building') {
    return 'The mould is being cut. Nothing to order until it is ready, so use the time to sharpen your estimates.';
  }
  if (s.design.iterations === 0 && s.knowledge.defect.median > 0.05) {
    return `About ${Math.round(s.knowledge.defect.median * 100)}% of units may break. A second prototype round is cheaper than a second mould.`;
  }
  return `A ${toolingName(method)} is ${gbp(method.toolingCost)} before a single unit. Be sure of the design and the demand first.`;
}
