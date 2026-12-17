/** Level 1 product ideas. Each prior is a lognormal belief (median, sigma in log space);
 * the hidden truth for a run is drawn from the same prior, so the player's starting
 * estimate is honest but vague. */

export type FactId = 'wtp' | 'market' | 'cac' | 'unitCost' | 'defect';

export interface Prior {
  median: number;
  sigma: number;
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
