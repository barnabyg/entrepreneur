import type { FactId } from '../engine/products';

export const eur = (n: number): string =>
  `${n < 0 ? '−' : ''}€${Math.round(Math.abs(n)).toLocaleString('en-GB')}`;

export const eurK = (n: number): string => {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(1)}m`;
  if (abs >= 10_000) return `${sign}€${Math.round(abs / 1000)}k`;
  if (abs >= 1_000) return `${sign}€${(abs / 1000).toFixed(1)}k`;
  return `${sign}€${Math.round(abs)}`;
};

export const num = (n: number): string => Math.round(n).toLocaleString('en-GB');

export const pct = (n: number): string => `${Math.round(n * 100)}%`;

export function ordinal(n: number): string {
  const r = Math.round(n);
  const tens = r % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? 'th'
      : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[r % 10] ?? 'th');
  return `${r}${suffix}`;
}

export function months(n: number): string {
  if (!Number.isFinite(n)) return 'Cash-positive';
  if (n >= 24) return '24+ months';
  return `${n.toFixed(1)} months`;
}

/** "91 in 100 outcomes were better" style phrasing for a luck percentile. */
export function luckPhrase(p: number): string {
  const better = Math.round((1 - p) * 100);
  if (p < 0.5) return `${better} in 100 outcomes were better`;
  return `${100 - better} in 100 outcomes were worse`;
}

export function luckWord(p: number): string {
  if (p < 0.15) return 'Very unlucky';
  if (p < 0.35) return 'Unlucky';
  if (p <= 0.65) return 'Average luck';
  if (p <= 0.85) return 'Lucky';
  return 'Very lucky';
}

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function formatFact(fact: FactId, v: number): string {
  switch (fact) {
    case 'market':
      return v >= 1000 ? `${Math.round(v / 1000)}k` : num(v);
    case 'defect':
      return `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
    case 'unitCost':
      return `€${v.toFixed(2)}`;
    default:
      return `€${Math.round(v)}`;
  }
}
