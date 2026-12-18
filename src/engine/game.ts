/** Game setup, player actions and the monthly turn. All functions return new state. */

import { closeCashMonth, initialCashbook, moveCash, recordTurn } from './cashflow';
import { CROWDFUND_NOISE, CROWDFUND_PAYOUT, expectedPledges } from './crowdfunding';
import { initialDesign } from './design';
import { applyChoice, checkOffers, drawEvent } from './events';
import { OVERHEAD_PRE_LAUNCH, simulateMonth, unitCostFor, type Facts } from './economics';
import { forecastSellingMonth } from './forecast';
import { noteDeclinedOffer } from './declinedFunding';
import { DAY_JOB_INCOME, initialFunding } from './funding';
import { stageMonths } from './pace';
import { FACT_IDS, initialKnowledge, refine } from './knowledge';
import { leadTime, manufacturingBlock, orderSizes } from './manufacturing';
import { clampDefect, productById, type FactId } from './products';
import { normal, normalCdf, stream } from './rng';
import { applyPopupBudget } from './popups';
import { resolveStatus } from './status';
import { initialTax } from './tax';
import { initialGrowth } from './growth';
import { adFloor } from './investorTargets';
import { monthSteps, systemEvents, type MonthContext } from './systems';
import {
  addFeed,
  emptyLedger,
  isLaunched,
  type GameEvent,
  type GameState,
  type LaunchResult,
  type MonthReport,
  type ResearchKind,
  type ResearchResult,
} from './state';

export const STARTING_CASH = 15_000;
export const PROTOTYPE_COST = 8_000;
export const PROTOTYPE_MONTHS = 2;
/** Months a piece of research takes at full pace. */
export const RESEARCH_MONTHS = 1;
export const CROWDFUNDING_FEE = 1_000;
export { MAX_MONTHS } from './status';

export interface ResearchDef {
  label: string;
  detail: string;
  cost: number;
  fact: FactId;
  sigma: number;
  needsPrototype: boolean;
}

export const RESEARCH: Record<ResearchKind, ResearchDef> = {
  desk: {
    label: 'Desk research',
    detail: 'Reports and competitor data. Roughly sizes the market.',
    cost: 500,
    fact: 'market',
    sigma: 0.25,
    needsPrototype: false,
  },
  survey: {
    label: 'Customer survey',
    detail: 'Ask 300 target customers what they would pay.',
    cost: 2_500,
    fact: 'wtp',
    sigma: 0.08,
    needsPrototype: false,
  },
  testAds: {
    label: 'Test ad campaign',
    detail: 'Two weeks of small ads to a pre-order page. Shows what a customer costs.',
    cost: 1_500,
    fact: 'cac',
    sigma: 0.15,
    needsPrototype: true,
  },
};

export function newGame(productId: string, seed: number): GameState {
  const product = productById(productId);
  const world = {} as Facts;
  for (const id of FACT_IDS) {
    const prior = product.priors[id];
    world[id] = prior.median * Math.exp(prior.sigma * normal(stream(seed, 'world', productId, id)));
  }
  world.defect = clampDefect(world.defect);
  return {
    seed,
    productId,
    world,
    knowledge: initialKnowledge(product),
    ops: {
      month: 1,
      cash: STARTING_CASH,
      price: product.startingPrice,
      adBudget: 1_000,
      stock: 0,
      stockValue: 0,
      orders: [],
      receivables: [],
      loans: [],
      reputation: 4,
      wordOfMouth: 0,
      cumulativeSold: 0,
      modifiers: [],
      retailActive: false,
      defectFixed: false,
      owedUnits: 0,
      shippingPerUnit: product.shippingPerUnit,
      storagePerUnit: product.storagePerUnit,
      salary: DAY_JOB_INCOME,
      vatRate: 0,
      vatCollected: 0,
      payroll: 0,
      marketplaceShare: 0,
    },
    ownership: 1,
    status: 'playing',
    history: [],
    inbox: [],
    feed: [
      {
        month: 1,
        text: `You start building the ${product.name} in the evenings, around your day job.`,
        tone: 'neutral',
      },
    ],
    ledger: emptyLedger(),
    monthStartCash: STARTING_CASH,
    cashbook: initialCashbook(),
    pendingResearch: [],
    design: initialDesign(),
    prototype: { status: 'none', readyMonth: 0, iterating: false },
    crowdfunding: { status: 'none', goalUnits: 0, pledgedUnits: 0, success: false },
    offersMade: [],
    eventHistory: {},
    funding: initialFunding(),
    investor: null,
    tax: initialTax(),
    growth: initialGrowth(),
    stats: {
      firstOrder: null,
      unitsOrdered: 0,
      adSpend: 0,
      adBuyers: 0,
      unitsSold: 0,
      revenue: 0,
      priceUnits: 0,
      defectIgnored: false,
      loanTaken: false,
      investorTaken: false,
      launchMonth: null,
      lucks: [],
      researchSpend: 0,
    },
    lastReport: null,
    nextEventId: 1,
  };
}

// ---------- Actions ----------

function draft(state: GameState): GameState {
  return structuredClone(state);
}

export function setPrice(state: GameState, price: number): GameState {
  const s = draft(state);
  s.ops.price = Math.max(1, Math.round(price));
  return s;
}

export function setAdBudget(state: GameState, budget: number): GameState {
  const s = draft(state);
  // Marta's minimum ad budget after a missed target holds the budget up.
  s.ops.adBudget = Math.max(adFloor(s), Math.round(budget / 250) * 250);
  return s;
}

export function canResearch(state: GameState, kind: ResearchKind): string | null {
  const def = RESEARCH[kind];
  if (state.pendingResearch.some((p) => p.kind === kind)) return 'Already under way';
  if (def.needsPrototype && state.prototype.status !== 'done') return 'Needs a prototype';
  if (state.knowledge[def.fact].sigma <= def.sigma) return 'Already done';
  if (state.ops.cash < def.cost) return 'Not enough cash';
  return null;
}

export function buyResearch(state: GameState, kind: ResearchKind): GameState {
  if (canResearch(state, kind)) return state;
  const s = draft(state);
  const cost = RESEARCH[kind].cost;
  moveCash(s, 'research', -cost);
  s.ledger.research += cost;
  s.stats.researchSpend += cost;
  s.pendingResearch.push({ kind, readyMonth: s.ops.month + stageMonths(s, RESEARCH_MONTHS) - 1 });
  return s;
}

export function canBuildPrototype(state: GameState): string | null {
  if (state.prototype.status !== 'none') return 'Already started';
  if (state.design.material === null) return 'Choose a material first';
  if (state.ops.cash < PROTOTYPE_COST) return 'Not enough cash';
  return null;
}

export function buildPrototype(state: GameState): GameState {
  if (canBuildPrototype(state)) return state;
  const s = draft(state);
  moveCash(s, 'development', -PROTOTYPE_COST);
  s.ledger.prototype += PROTOTYPE_COST;
  s.prototype = {
    status: 'building',
    readyMonth: s.ops.month + stageMonths(s, PROTOTYPE_MONTHS) - 1,
    iterating: false,
  };
  return s;
}

export interface OrderQuote {
  /** The maker's firm price per unit: what the order is charged at. */
  unitCost: number;
  total: number;
  /** Paid when the order is placed. */
  deposit: number;
  /** Paid when the stock arrives. */
  balance: number;
  /** What the player expected to pay per unit, for comparison with the quote. */
  estimatedUnitCost: number;
}

/** The maker's firm quote for an order: exactly what `placeOrder` charges. */
export function orderQuote(state: GameState, qty: number): OrderQuote {
  const unitCost = unitCostFor(qty, state.world.unitCost);
  const total = qty * unitCost;
  const deposit = total / 2;
  return {
    unitCost,
    total,
    deposit,
    balance: total - deposit,
    estimatedUnitCost: estimatedUnitCost(state, qty),
  };
}

/** The player's own estimate of the unit cost, for display before ordering. */
export function estimatedUnitCost(state: GameState, qty: number): number {
  return unitCostFor(qty, state.knowledge.unitCost.median);
}

export function canOrder(state: GameState, qty: number): string | null {
  if (state.prototype.status !== 'done') return 'Needs a finished prototype';
  const blocked = manufacturingBlock(state);
  if (blocked) return blocked;
  if (!orderSizes(state).includes(qty)) return 'The maker does not take orders of that size';
  if (state.ops.cash < orderQuote(state, qty).deposit) return 'Not enough cash for the deposit';
  return null;
}

export function placeOrder(state: GameState, qty: number): GameState {
  if (canOrder(state, qty)) return state;
  const s = draft(state);
  const { unitCost, deposit, balance } = orderQuote(s, qty);
  moveCash(s, 'stockDeposit', -deposit);
  s.ledger.deposits += deposit;
  s.ops.orders.push({
    qty,
    unitCost,
    arrivesMonth: s.ops.month + leadTime(s),
    balanceDue: balance,
    ...(s.design.method === null ? {} : { method: s.design.method }),
  });
  s.stats.unitsOrdered += qty;
  if (!s.stats.firstOrder) {
    const sigmas = {} as Record<FactId, number>;
    for (const id of FACT_IDS) sigmas[id] = s.knowledge[id].sigma;
    s.stats.firstOrder = { month: s.ops.month, qty, sigmas };
  }
  addFeed(
    s,
    `Ordered ${qty.toLocaleString('en-GB')} units. Arriving in month ${s.ops.month + leadTime(s)}.`,
  );
  return s;
}

export function canCrowdfund(state: GameState): string | null {
  if (state.prototype.status !== 'done') return 'Needs a finished prototype';
  if (state.crowdfunding.status !== 'none') return 'You can only run one campaign';
  if (state.ops.cash < CROWDFUNDING_FEE) return 'Not enough cash';
  return null;
}

export function startCrowdfunding(state: GameState, goalUnits: number): GameState {
  if (canCrowdfund(state)) return state;
  const s = draft(state);
  moveCash(s, 'fees', -CROWDFUNDING_FEE);
  s.ledger.fees += CROWDFUNDING_FEE;
  s.crowdfunding = { status: 'running', goalUnits, pledgedUnits: 0, success: false };
  return s;
}

export function respond(state: GameState, eventId: number, choiceId: string): GameState {
  const s = draft(state);
  noteDeclinedOffer(s, eventId, choiceId);
  applyChoice(s, eventId, choiceId, systemEvents());
  return s;
}

/** Events that must be answered (or, for moments, acknowledged) before the month can end. */
export function blockingEvents(state: GameState) {
  return state.inbox.filter((e) => e.tier === 'modal');
}

// ---------- The monthly turn ----------

export function endMonth(state: GameState): { state: GameState; report: MonthReport } {
  const s = draft(state);
  const month = s.ops.month;
  const product = productById(s.productId);
  const startCash = s.monthStartCash;
  const spent = { ...s.ledger };
  const feedMarker = s.feed[0];

  const zWeb = normal(stream(s.seed, 'sales', month));
  const zRetail = normal(stream(s.seed, 'retail', month));

  // Launch month: snapshot the forecast the player is betting on, before the dice roll.
  const arriving = s.ops.orders.filter((o) => o.arrivesMonth <= month);
  const stockThisMonth = s.ops.stock + arriving.reduce((n, o) => n + o.qty, 0);
  let launchSnapshot: Omit<LaunchResult, 'actual' | 'luck'> | null = null;
  if (!isLaunched(s) && stockThisMonth > 0) {
    const value = s.ops.stockValue + arriving.reduce((n, o) => n + o.qty * o.unitCost, 0);
    const unitCost = value / stockThisMonth;
    const fc = forecastSellingMonth(s.ops, s.knowledge, s.seed, stockThisMonth, unitCost);
    const truth = structuredClone(s.ops);
    const expected = simulateMonth(truth, s.world, 0, 0, adFloor(s));
    launchSnapshot = {
      samples: fc.samples,
      breakEven: fc.breakEven,
      expectedTrue: expected.unitsWeb + expected.unitsRetail,
    };
  }

  // Marta's minimum ad budget is spent whether or not there is anything to sell.
  const core = simulateMonth(s.ops, s.world, zWeb, zRetail, adFloor(s));
  recordTurn(s, core);
  const sold = core.unitsWeb + core.unitsRetail;
  const sellingMonth = sold > 0 || core.unitsBackers > 0;
  const research: ResearchResult[] = [];
  const events: GameEvent[] = [];
  const ctx: MonthContext = { month, core, sellingMonth, research, events };
  const steps = monthSteps();
  if (core.arrivedUnits > 0) {
    // Feed items from the turn are dated next month: say which month the stock went on sale.
    addFeed(
      s,
      `${core.arrivedUnits.toLocaleString('en-GB')} units arrived from the factory in month ${month}.`,
    );
  }

  let luck: number | null = null;
  let launch: LaunchResult | null = null;
  if (sellingMonth) {
    luck = normalCdf(zWeb);
    s.stats.lucks.push(luck);
    s.stats.unitsSold += sold;
    s.stats.revenue += core.revenueWeb + core.revenueRetail;
    s.stats.priceUnits += s.ops.price * sold;
    s.stats.adSpend += core.ads;
    s.stats.adBuyers += core.adBuyers;
    if (!isLaunched(s)) {
      s.stats.launchMonth = month;
      if (launchSnapshot) launch = { ...launchSnapshot, actual: sold, luck };
      s.knowledge.defect = refine(
        s.knowledge.defect,
        s.world.defect,
        0.15,
        normal(stream(s.seed, 'research', 'defect', 'launch')),
        'Customer returns',
      );
    }
    // Selling teaches you about the market, a little each month. One fixed error per fact
    // that shrinks, so estimates converge on the truth instead of wandering.
    for (const fact of ['wtp', 'market', 'cac'] as const) {
      const before = s.knowledge[fact];
      s.knowledge[fact] = refine(
        before,
        s.world[fact],
        Math.max(0.1, before.sigma * 0.8),
        normal(stream(s.seed, 'research', fact, 'sales')),
        'Your sales data',
      );
    }
    const target = s.ops.defectFixed ? 4.6 : 4.7 - s.world.defect * 9;
    s.ops.reputation += (target - s.ops.reputation) * 0.3;
    s.ops.reputation = Math.min(5, Math.max(1, s.ops.reputation));
  }

  for (const step of steps.afterSales) step(s, ctx);

  // Research lands at the end of the month.
  const landing = s.pendingResearch.filter((p) => p.readyMonth <= month);
  s.pendingResearch = s.pendingResearch.filter((p) => p.readyMonth > month);
  for (const { kind } of landing) {
    const def = RESEARCH[kind];
    const before = s.knowledge[def.fact];
    const after = refine(
      before,
      s.world[def.fact],
      def.sigma,
      normal(stream(s.seed, 'research', def.fact, kind)),
      def.label,
    );
    s.knowledge[def.fact] = after;
    research.push({ fact: def.fact, before, after });
    addFeed(s, `${def.label} results are in.`, 'good');
  }

  if (s.prototype.status === 'building' && month >= s.prototype.readyMonth) {
    s.prototype.status = 'done';
    const before = s.knowledge.unitCost;
    s.knowledge.unitCost = refine(
      before,
      s.world.unitCost,
      0.04,
      normal(stream(s.seed, 'research', 'unitCost', 'prototype')),
      'Factory quote',
    );
    research.push({ fact: 'unitCost', before, after: s.knowledge.unitCost });
    const beforeDefect = s.knowledge.defect;
    s.knowledge.defect = refine(
      beforeDefect,
      s.world.defect,
      0.45,
      normal(stream(s.seed, 'research', 'defect', 'prototype')),
      'Prototype testing',
    );
    research.push({ fact: 'defect', before: beforeDefect, after: s.knowledge.defect });
    addFeed(s, `Your ${product.name} prototype is ready. You can order from the factory.`, 'good');
  }

  if (s.crowdfunding.status === 'running') {
    const z = normal(stream(s.seed, 'crowdfunding'));
    const expected = expectedPledges(s.ops.price, s.world.market, s.world.wtp);
    const pledged = Math.round(expected * Math.exp(CROWDFUND_NOISE * z));
    const success = pledged >= s.crowdfunding.goalUnits;
    s.crowdfunding = { ...s.crowdfunding, status: 'done', pledgedUnits: pledged, success };
    if (success) {
      const raised = pledged * s.ops.price * CROWDFUND_PAYOUT;
      moveCash(s, 'crowdfunding', raised);
      s.ledger.funding += raised;
      s.ops.owedUnits += pledged;
      addFeed(
        s,
        `Crowdfunding hit its goal: ${pledged} backers paid £${Math.round(raised).toLocaleString('en-GB')}.`,
        'good',
      );
    } else {
      addFeed(
        s,
        `Crowdfunding missed its goal: ${pledged} of ${s.crowdfunding.goalUnits} pledged. No money raised.`,
        'bad',
      );
    }
    for (const fact of ['market', 'wtp'] as const) {
      const before = s.knowledge[fact];
      const after = refine(
        before,
        s.world[fact],
        Math.max(0.12, before.sigma * 0.5),
        normal(stream(s.seed, 'research', fact, 'crowdfunding')),
        'Crowdfunding',
      );
      s.knowledge[fact] = after;
      research.push({ fact, before, after });
    }
  }

  for (const step of steps.afterBuilds) step(s, ctx);

  const dice = drawEvent(s, stream(s.seed, 'events', month));
  if (dice) events.push(dice);
  events.push(...checkOffers(s, stream(s.seed, 'offers', month)));

  for (const step of steps.afterEvents) step(s, ctx);
  applyPopupBudget(s, events);

  s.history.push({
    month,
    cash: s.ops.cash,
    revenue: core.revenueWeb + core.revenueRetail,
    operatingProfit: core.operatingProfit,
    recurringCashFlow: core.cashFlow + core.balancePaid,
    unitsSold: sold,
    unitsWeb: core.unitsWeb,
    unitsRetail: core.unitsRetail,
    stock: s.ops.stock,
    luck,
  });

  s.status = resolveStatus(s);

  const report: MonthReport = {
    month,
    startCash,
    endCash: s.ops.cash,
    core,
    spent,
    luck,
    launch,
    research,
    events,
    notes: feedMarker ? s.feed.slice(0, Math.max(0, s.feed.indexOf(feedMarker))) : [...s.feed],
  };
  closeCashMonth(s, month, startCash);
  s.ledger = emptyLedger();
  s.monthStartCash = s.ops.cash;
  s.lastReport = report;
  return { state: s, report };
}

/** Months of runway at the average recurring cash burn of the last three months. */
export function runway(state: GameState): number {
  const recent = state.history.slice(-3);
  const burn =
    recent.length > 0
      ? -recent.reduce((sum, h) => sum + h.recurringCashFlow, 0) / recent.length
      : OVERHEAD_PRE_LAUNCH - state.ops.salary;
  if (burn <= 0) return Infinity;
  return state.ops.cash / burn;
}
