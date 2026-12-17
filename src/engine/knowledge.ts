/** What the player believes about the hidden market facts. Each belief is a lognormal
 * estimate; research replaces it with a narrower one centred on an honest noisy reading
 * of the truth. */

import type { Facts } from './economics';
import { FACT_LABELS, type FactId, type Prior, type ProductDef } from './products';
import { normal, stream, type Rng } from './rng';

export interface Estimate {
  median: number;
  sigma: number;
  source: string;
}

export type Knowledge = Record<FactId, Estimate>;

export const FACT_IDS: readonly FactId[] = ['wtp', 'market', 'cac', 'unitCost', 'defect'];
/** Standard normal z for a two-sided 90% range. */
export const Z90 = 1.645;

export function initialKnowledge(product: ProductDef): Knowledge {
  const k = {} as Knowledge;
  for (const id of FACT_IDS) {
    k[id] = { ...product.priors[id], source: 'Gut feeling' };
  }
  return k;
}

/** The range that holds the truth 9 times in 10. */
export function range90(estimate: Estimate): [number, number] {
  return [
    estimate.median * Math.exp(-Z90 * estimate.sigma),
    estimate.median * Math.exp(Z90 * estimate.sigma),
  ];
}

export type Confidence = 'guess' | 'rough' | 'solid';

export function confidence(estimate: Estimate): Confidence {
  if (estimate.sigma > 0.35) return 'guess';
  if (estimate.sigma > 0.15) return 'rough';
  return 'solid';
}

/** A narrower estimate centred on a reading of the truth with error matching its width. */
export function refine(
  estimate: Estimate,
  truth: number,
  newSigma: number,
  z: number,
  source: string,
): Estimate {
  if (newSigma >= estimate.sigma) return estimate;
  return { median: truth * Math.exp(newSigma * z), sigma: newSigma, source };
}

/** The player's own estimates as one world (each fact at its median), for "what would this
 * do" sums. */
export function believedFacts(knowledge: Knowledge): Facts {
  const facts = {} as Facts;
  for (const id of FACT_IDS) facts[id] = knowledge[id].median;
  return facts;
}

/** Draw one plausible world from the player's beliefs. */
export function sampleFacts(knowledge: Knowledge, rng: Rng): Facts {
  const facts = {} as Facts;
  for (const id of FACT_IDS) {
    const e = knowledge[id];
    facts[id] = e.median * Math.exp(e.sigma * normal(rng));
  }
  return facts;
}

export function factLabel(id: FactId): string {
  return FACT_LABELS[id];
}

/**
 * Hidden truth for a set of lognormal beliefs: each fact's median times its own noise, drawn
 * from `stream(seed, ...keys, fact)`, so the same seed and keys always give the same truth.
 */
export function drawTruth<F extends string>(
  priors: Record<F, Prior>,
  facts: readonly F[],
  seed: number,
  ...keys: (string | number)[]
): Record<F, number> {
  const truth = {} as Record<F, number>;
  for (const fact of facts) {
    const p = priors[fact];
    truth[fact] = p.median * Math.exp(p.sigma * normal(stream(seed, ...keys, fact)));
  }
  return truth;
}
