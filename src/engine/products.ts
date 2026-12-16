/** Level 1 product ideas. Each prior is a lognormal belief (median, sigma in log space);
 * the hidden truth for a run is drawn from the same prior, so the player's starting
 * estimate is honest but vague. */

export type FactId = 'wtp' | 'market' | 'cac' | 'unitCost' | 'defect';

export interface Prior {
  median: number;
  sigma: number;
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
