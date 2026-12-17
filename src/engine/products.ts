/** Level 1 product ideas. Each prior is a lognormal belief (median, sigma in log space);
 * the hidden truth for a run is drawn from the same prior, so the player's starting
 * estimate is honest but vague. */

import { unitCostFor } from './economics';

export type FactId = 'wtp' | 'market' | 'cac' | 'unitCost' | 'defect';

export interface Prior {
  median: number;
  sigma: number;
}

/** Defect rates stay within these bounds whatever materials, methods and fixes do. */
export const DEFECT_MIN = 0.005;
export const DEFECT_MAX = 0.35;

export function clampDefect(rate: number): number {
  return Math.min(DEFECT_MAX, Math.max(DEFECT_MIN, rate));
}

/** Facts a material shifts. `shipping` scales the product's shipping cost per unit. */
export type DesignFact = 'unitCost' | 'defect' | 'wtp' | 'shipping';

/** A material the product can be made from. Each effect is a lognormal belief about a
 * multiplier on the product's base fact; the hidden truth is drawn from the same belief. */
export interface MaterialDef {
  id: string;
  name: string;
  /** One line on the trade-off, shown on the material card. */
  blurb: string;
  /** Art style for the card illustration. */
  finish: 'clear' | 'matte' | 'glazed' | 'metal' | 'soft' | 'woven';
  effects: Record<DesignFact, Prior>;
}

function effects(unitCost: number, defect: number, wtp: number, shipping: number) {
  return {
    unitCost: { median: unitCost, sigma: 0.12 },
    defect: { median: defect, sigma: 0.3 },
    wtp: { median: wtp, sigma: 0.07 },
    shipping: { median: shipping, sigma: 0.06 },
  };
}

export type MethodId = 'smallBatch' | 'injection' | 'overseas';

/** Facts a manufacturing method shifts, as multipliers on the material's truth. */
export type MethodFact = 'unitCost' | 'defect';

/** How the product is made. Unit cost and defect effects are hidden lognormal multipliers;
 * lead time and customs risk are hidden too (see `methodLogistics`). Tooling and order sizes
 * are quoted, known facts. */
export interface MethodDef {
  id: MethodId;
  name: string;
  blurb: string;
  effects: Record<MethodFact, Prior>;
  /** Paid up front before the first order with this method; 0 for none. */
  toolingCost: number;
  /** Months to make the tooling. The toolmaker's time, not yours. */
  toolingMonths: number;
  /** Months from order to delivery the maker quotes at best. */
  leadTime: number;
  /** Chance that this maker really takes a month longer than `leadTime`. */
  leadTimeSlip: number;
  /** Order sizes the maker accepts, smallest first. */
  sizes: readonly number[];
  /** Typical extra monthly chance that a shipment in transit is held at customs for a month.
   * The truth for a run is drawn around it (`CUSTOMS_SIGMA`). */
  customsRisk: number;
}

/** The three ways to make a product. `mould` is the injection mould price for this product. */
function methods(mould: number): readonly MethodDef[] {
  return [
    {
      id: 'smallBatch',
      name: 'Small batch',
      blurb: 'A local workshop and 3D printers. No tooling and quick, but every unit is dear.',
      effects: { unitCost: { median: 1.3, sigma: 0.1 }, defect: { median: 1.15, sigma: 0.2 } },
      toolingCost: 0,
      toolingMonths: 0,
      leadTime: 1,
      leadTimeSlip: 0.15,
      sizes: [100, 250, 500],
      customsRisk: 0,
    },
    {
      id: 'injection',
      name: 'Injection moulding',
      blurb:
        'A steel mould up front, then cheap, consistent units. A design change means a new mould.',
      effects: { unitCost: { median: 0.8, sigma: 0.08 }, defect: { median: 0.85, sigma: 0.2 } },
      toolingCost: mould,
      toolingMonths: 2,
      leadTime: 2,
      leadTimeSlip: 0.25,
      sizes: [1000, 2500, 5000, 10000],
      customsRisk: 0,
    },
    {
      id: 'overseas',
      name: 'Overseas factory',
      blurb:
        'The lowest unit cost, at volume only. Three months by sea, more defects, more customs trouble.',
      effects: { unitCost: { median: 0.6, sigma: 0.1 }, defect: { median: 1.6, sigma: 0.3 } },
      toolingCost: Math.round((mould * 0.6) / 500) * 500,
      toolingMonths: 2,
      leadTime: 3,
      leadTimeSlip: 0.4,
      sizes: [2500, 5000, 10000],
      customsRisk: 0.15,
    },
  ];
}

export interface ProductDef {
  id: string;
  name: string;
  tagline: string;
  /** Accent colour used for the product's art. */
  colour: string;
  priors: Record<FactId, Prior>;
  /** Shipping, packing and payment fees per unit on the web shop. */
  shippingPerUnit: number;
  /** Warehouse cost per unit per month. */
  storagePerUnit: number;
  startingPrice: number;
  /** Materials offered in the Design stage. The first is the plain default. */
  materials: readonly MaterialDef[];
  /** Manufacturing methods offered once the design is settled. */
  methods: readonly MethodDef[];
}

export const PRODUCTS: readonly ProductDef[] = [
  {
    id: 'sprig',
    name: 'Sprig herb keeper',
    tagline: 'Keeps cut herbs fresh for three weeks.',
    colour: '#0F766E',
    priors: {
      wtp: { median: 32, sigma: 0.28 },
      market: { median: 150_000, sigma: 0.55 },
      cac: { median: 16, sigma: 0.6 },
      unitCost: { median: 11, sigma: 0.25 },
      defect: { median: 0.06, sigma: 0.8 },
    },
    shippingPerUnit: 6,
    storagePerUnit: 0.15,
    startingPrice: 34,
    methods: methods(15_000),
    materials: [
      {
        id: 'recycledPlastic',
        name: 'Recycled plastic',
        blurb: 'Cheapest and light to ship, with a green story. Feels less special.',
        finish: 'matte',
        effects: effects(0.78, 0.8, 0.9, 0.85),
      },
      {
        id: 'glass',
        name: 'Glass',
        blurb: 'Premium feel, so people pay more. Fragile in the post.',
        finish: 'clear',
        effects: effects(1.05, 1.5, 1.12, 1.15),
      },
      {
        id: 'ceramic',
        name: 'Ceramic',
        blurb: 'Looks lovely on a worktop and sells high. Heavy to ship.',
        finish: 'glazed',
        effects: effects(1.2, 1.1, 1.2, 1.45),
      },
    ],
  },
  {
    id: 'lumo',
    name: 'Lumo bike light',
    tagline: 'A rear light that glows brighter when you brake.',
    colour: '#C2410C',
    priors: {
      wtp: { median: 45, sigma: 0.3 },
      market: { median: 100_000, sigma: 0.6 },
      cac: { median: 22, sigma: 0.6 },
      unitCost: { median: 15, sigma: 0.3 },
      defect: { median: 0.08, sigma: 0.8 },
    },
    shippingPerUnit: 5,
    storagePerUnit: 0.1,
    startingPrice: 49,
    methods: methods(18_000),
    materials: [
      {
        id: 'abs',
        name: 'ABS plastic',
        blurb: 'Cheap and light. Cracks in the cold and looks like every other light.',
        finish: 'matte',
        effects: effects(0.8, 1.2, 0.9, 0.95),
      },
      {
        id: 'aluminium',
        name: 'Aluminium',
        blurb: 'Tough and premium. Costs more per unit.',
        finish: 'metal',
        effects: effects(1.2, 0.7, 1.12, 1.0),
      },
      {
        id: 'silicone',
        name: 'Silicone',
        blurb: 'Stretches onto any bike. Middle of the road on cost and price.',
        finish: 'soft',
        effects: effects(0.95, 0.95, 1.0, 0.9),
      },
    ],
  },
  {
    id: 'snug',
    name: 'Snug cooling pet bed',
    tagline: 'Keeps dogs cool on hot days, no electricity needed.',
    colour: '#1D4ED8',
    priors: {
      wtp: { median: 58, sigma: 0.25 },
      market: { median: 120_000, sigma: 0.5 },
      cac: { median: 26, sigma: 0.55 },
      unitCost: { median: 21, sigma: 0.2 },
      defect: { median: 0.04, sigma: 0.7 },
    },
    shippingPerUnit: 12,
    storagePerUnit: 0.4,
    startingPrice: 59,
    methods: methods(14_000),
    materials: [
      {
        id: 'gel',
        name: 'Gel pad',
        blurb: 'Cools best. Claws can puncture it.',
        finish: 'soft',
        effects: effects(1.0, 1.25, 1.05, 1.0),
      },
      {
        id: 'bamboo',
        name: 'Bamboo fibre',
        blurb: 'Breathable, tough and eco. Costs more to make.',
        finish: 'woven',
        effects: effects(1.15, 0.75, 1.1, 0.95),
      },
      {
        id: 'recycledMesh',
        name: 'Recycled mesh',
        blurb: 'Cheapest and lightest. Cools less, so people pay less.',
        finish: 'matte',
        effects: effects(0.8, 1.0, 0.88, 0.8),
      },
    ],
  },
];

/** A batch size and the gut-feeling cost of one unit made the cheapest way at that size. */
export interface HunchPoint {
  qty: number;
  method: MethodId;
  unitCost: number;
  /** Tooling the method needs before the first unit (0 for none). */
  tooling: number;
  /** The smallest order the method's maker takes. */
  minOrder: number;
}

export interface HunchCosts {
  /** A first batch a founder on savings can afford: small, so every unit is dear. */
  firstBatch: HunchPoint;
  /** Volume production, once the money is there. Tooling not in the unit cost: see `tooling`. */
  atScale: HunchPoint;
  /** Every batch size any maker takes, smallest first. */
  curve: HunchPoint[];
}

export const HUNCH_FIRST_BATCH = 250;
export const HUNCH_AT_SCALE = 5000;

/**
 * What the founder's hunch says a unit costs at each batch size, before any research: the
 * product's prior median, the method's expected effect and the volume discount. Never the
 * hidden truth. The prior alone is a cost at a 1,000 batch with no method effect, which no
 * maker actually quotes, so the idea card states these instead.
 */
export function hunchCosts(product: ProductDef): HunchCosts {
  const base = product.priors.unitCost.median;
  const sizes = [...new Set(product.methods.flatMap((m) => m.sizes))].sort((a, b) => a - b);
  const curve = sizes.map((qty) => {
    let best: HunchPoint | null = null;
    for (const m of product.methods) {
      if (!m.sizes.includes(qty)) continue;
      const unitCost = unitCostFor(qty, base * m.effects.unitCost.median);
      if (!best || unitCost < best.unitCost) {
        best = { qty, method: m.id, unitCost, tooling: m.toolingCost, minOrder: m.sizes[0] ?? qty };
      }
    }
    if (!best) throw new Error(`No maker takes ${String(qty)}`);
    return best;
  });
  const at = (qty: number) => {
    const point = curve.find((p) => p.qty === qty) ?? curve.at(-1);
    if (!point) throw new Error(`${product.id} has no makers`);
    return point;
  };
  return { firstBatch: at(HUNCH_FIRST_BATCH), atScale: at(HUNCH_AT_SCALE), curve };
}

export function productById(id: string): ProductDef {
  const product = PRODUCTS.find((p) => p.id === id);
  if (!product) throw new Error(`Unknown product ${id}`);
  return product;
}

export const FACT_LABELS: Record<FactId, string> = {
  wtp: 'Price most people will pay',
  market: 'Potential customers',
  cac: 'Ad cost per customer',
  unitCost: 'Factory cost per unit',
  defect: 'Units that break',
};
