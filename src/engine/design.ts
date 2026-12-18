/**
 * The Design stage: what the product is made of. A material shifts the hidden unit cost,
 * defect rate, price customers will pay and shipping cost.
 *
 * `s.world` and `s.ops.shippingPerUnit` always hold the truth for the chosen design. A
 * choice applies the material's effect once, as a ratio against the previous material, so
 * edits other systems made to the truth (a supplier price rise) survive a change.
 *
 * Manufacturing methods (`manufacturing.ts`) extend `DesignState` with the method, its
 * tooling and prototype refinement rounds.
 */

import { moveCash } from './cashflow';
import type { Facts } from './economics';
import { stageMonths } from './pace';
import { PROTOTYPE_MONTHS } from './game';
import { drawTruth, type Estimate } from './knowledge';
import { chosenMethod } from './manufacturing';
import {
  clampDefect,
  productById,
  type DesignFact,
  type MaterialDef,
  type MethodId,
  type ProductDef,
} from './products';
import { addFeed, type GameState } from './state';
import { midSentence } from './format';

export interface DesignState {
  /** Chosen material id, or null before the Design stage is done. */
  material: string | null;
  /** Material changes made after a prototype. */
  changes: number;
  /** Chosen manufacturing method, or null until decided. */
  method: MethodId | null;
  /** The mould (or factory tooling) for one method and the current design. */
  tooling: { status: 'none' | 'building' | 'done'; method: MethodId | null; readyMonth: number };
  /** Tooling paid for over the run (a second one means the first was scrapped). */
  toolingBought: number;
  /** Extra prototype rounds run to lower the defect rate. */
  iterations: number;
  /** The first tooling paid for: when, how much, and whether demand was still untested. */
  firstTooling: { month: number; cost: number; demandUntested: boolean } | null;
  /** Makers that have quoted (prototype in hand): their lead time is known. */
  quoted: MethodId[];
  /** Shipments received per maker: experience of their customs hold-ups. */
  shipments: Partial<Record<MethodId, number>>;
}

/** Rebuilding the prototype in a new material. Takes as long as a prototype. */
export const MATERIAL_CHANGE_COST = 5_000;

export const DESIGN_FACTS: readonly DesignFact[] = ['unitCost', 'defect', 'wtp', 'shipping'];

const NEUTRAL: Record<DesignFact, number> = { unitCost: 1, defect: 1, wtp: 1, shipping: 1 };

export function initialDesign(): DesignState {
  return {
    material: null,
    changes: 0,
    method: null,
    tooling: { status: 'none', method: null, readyMonth: 0 },
    toolingBought: 0,
    iterations: 0,
    firstTooling: null,
    quoted: [],
    shipments: {},
  };
}

export function materialById(product: ProductDef, id: string): MaterialDef | undefined {
  return product.materials.find((m) => m.id === id);
}

export function chosenMaterial(s: GameState): MaterialDef | null {
  if (s.design.material === null) return null;
  return materialById(productById(s.productId), s.design.material) ?? null;
}

/** Hidden multipliers for one material. Drawn from its own stream, so the same seed and
 * the same choice always give the same truth, whatever was picked before. */
export function materialTruth(s: GameState, material: MaterialDef): Record<DesignFact, number> {
  return drawTruth(material.effects, DESIGN_FACTS, s.seed, 'design', s.productId, material.id);
}

/**
 * What the player expects of a material before (or instead of) choosing it: product prior
 * times the expected effect, widened by the effect's own uncertainty. Willingness to pay
 * keeps what research taught about the product and swaps the material part.
 */
export function materialOutlook(s: GameState, materialId: string): Record<DesignFact, Estimate> {
  const product = productById(s.productId);
  const material = materialById(product, materialId);
  if (!material) throw new Error(`Unknown material ${materialId}`);
  const current = chosenMaterial(s);
  if (current?.id === materialId) {
    // What you already know about your own material, prototype included.
    const k = s.knowledge;
    return {
      unitCost: k.unitCost,
      defect: k.defect,
      wtp: k.wtp,
      shipping: { median: s.ops.shippingPerUnit, sigma: 0, source: 'Courier quote' },
    };
  }
  const widen = (a: number, b: number) => Math.sqrt(a * a + b * b);
  const fx = material.effects;
  const source = 'Design estimate';
  // The chosen manufacturing method shifts cost and defects on top of the material.
  const mx = chosenMethod(s)?.effects ?? {
    unitCost: { median: 1, sigma: 0 },
    defect: { median: 1, sigma: 0 },
  };

  const wtpNow = s.knowledge.wtp;
  const oldFx = current?.effects.wtp ?? { median: 1, sigma: 0 };
  const baseWtpSigma = Math.sqrt(Math.max(0, wtpNow.sigma ** 2 - oldFx.sigma ** 2));
  return {
    unitCost: {
      median: product.priors.unitCost.median * fx.unitCost.median * mx.unitCost.median,
      sigma: widen(widen(product.priors.unitCost.sigma, fx.unitCost.sigma), mx.unitCost.sigma),
      source,
    },
    defect: {
      median: product.priors.defect.median * fx.defect.median * mx.defect.median,
      sigma: widen(widen(product.priors.defect.sigma, fx.defect.sigma), mx.defect.sigma),
      source,
    },
    wtp: {
      median: (wtpNow.median / oldFx.median) * fx.wtp.median,
      sigma: widen(baseWtpSigma, fx.wtp.sigma),
      source: wtpNow.source,
    },
    shipping: {
      median: product.shippingPerUnit * fx.shipping.median,
      sigma: fx.shipping.sigma,
      source,
    },
  };
}

function isChange(s: GameState): boolean {
  return s.design.material !== null && s.prototype.status === 'done';
}

/** Reason the material cannot be chosen now, or null. Covers first choice and changes. */
export function canChooseMaterial(s: GameState, materialId: string): string | null {
  if (!materialById(productById(s.productId), materialId)) return 'Unknown material';
  if (s.design.material === materialId) return 'Already your material';
  if (s.prototype.status === 'building') return 'The prototype is being built';
  if (s.design.tooling.status === 'building') return 'The mould is being made for this design';
  if (s.stats.unitsOrdered > 0) return 'The factory has your order in this material';
  if (isChange(s) && s.ops.cash < MATERIAL_CHANGE_COST) return 'Not enough cash';
  return null;
}

/** Reason a material change after the prototype is blocked, or null. */
export function canChangeMaterial(s: GameState, materialId: string): string | null {
  if (s.prototype.status !== 'done') return 'Needs a finished prototype';
  return canChooseMaterial(s, materialId);
}

/** The price of choosing this material now: free before the prototype, a rebuild after. */
export function materialChoiceCost(s: GameState): { cost: number; months: number } {
  return isChange(s)
    ? { cost: MATERIAL_CHANGE_COST, months: stageMonths(s, PROTOTYPE_MONTHS) }
    : { cost: 0, months: 0 };
}

export function chooseMaterial(state: GameState, materialId: string): GameState {
  if (canChooseMaterial(state, materialId)) return state;
  const s = structuredClone(state);
  const product = productById(s.productId);
  const material = materialById(product, materialId);
  if (!material) return state;

  const outlook = materialOutlook(s, materialId);
  const previous = chosenMaterial(s);
  const before = previous ? materialTruth(s, previous) : NEUTRAL;
  const after = materialTruth(s, material);
  const world: Facts = s.world;
  for (const fact of ['unitCost', 'defect', 'wtp'] as const) {
    world[fact] *= after[fact] / before[fact];
  }
  world.defect = clampDefect(world.defect);
  s.ops.shippingPerUnit = product.shippingPerUnit * after.shipping;

  s.knowledge.unitCost = outlook.unitCost;
  s.knowledge.defect = outlook.defect;
  s.knowledge.wtp = outlook.wtp;

  if (isChange(s)) {
    const { cost, months } = materialChoiceCost(s);
    moveCash(s, 'development', -cost);
    s.ledger.prototype += cost;
    s.design.changes++;
    s.prototype = { status: 'building', readyMonth: s.ops.month + months - 1, iterating: false };
    addFeed(s, `Switched to ${midSentence(material.name)}. The prototype is being rebuilt.`);
  } else {
    addFeed(s, `Design settled: ${product.name} in ${midSentence(material.name)}.`);
  }
  if (s.design.tooling.status === 'done') {
    // A mould is cut for one design: a new material needs a new one.
    s.design.tooling = { status: 'none', method: null, readyMonth: 0 };
    addFeed(s, 'Your old mould does not fit the new design. You will need a new one.', 'bad');
  }
  s.design.material = material.id;
  return s;
}
