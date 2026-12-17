import type { StockOutlook } from '../engine/autoReorder';
import { range90, type Estimate } from '../engine/knowledge';
import type { FactId } from '../engine/products';

import { num } from '../engine/format';

export { capitalise, gbp, num, pct, pence, poundsPence } from '../engine/format';

export const gbpK = (n: number): string => {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}£${(abs / 1_000_000).toFixed(1)}m`;
  if (abs >= 10_000) return `${sign}£${Math.round(abs / 1000)}k`;
  if (abs >= 1_000) return `${sign}£${(abs / 1000).toFixed(1)}k`;
  return `${sign}£${Math.round(abs)}`;
};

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
      return `£${v.toFixed(2)}`;
    default:
      return `£${Math.round(v)}`;
  }
}

/** A maker's lead time as the player knows it: quoted exactly, or an estimated range. */
export function leadTimeText(o: { low: number; high: number; known: boolean }): string {
  const unit = (n: number) => (n === 1 ? 'month' : 'months');
  return o.known
    ? `${o.low} ${unit(o.low)}, quoted`
    : `${o.low}–${o.high} ${unit(o.high)}, estimate`;
}

/** A monthly customs-hold risk estimate as a 9-in-10 range. */
export function customsText(e: Estimate): string {
  if (e.median <= 0) return 'None';
  const [lo, hi] = range90(e);
  return `${Math.round(lo * 100)}–${Math.round(Math.min(hi, 1) * 100)}% a month`;
}

/** Months of cover as the top bar and the warehouse show it. */
export function coverText(o: StockOutlook): string {
  if (!Number.isFinite(o.cover)) return 'no sales yet';
  return `~${o.cover.toFixed(1)} mo`;
}

/** Shelf, orders on the way and the expected stockout, one line each, for a tooltip. */
export function stockLines(o: StockOutlook): string[] {
  const lines = [`On the shelf: ${num(o.shelf)} units`];
  for (const order of o.onOrder) {
    lines.push(`On the way: ${num(order.qty)} units, arriving at the end of month ${order.month}`);
  }
  if (o.onOrder.length === 0) lines.push('Nothing on order');
  lines.push(
    o.monthlySales > 0
      ? `Selling about ${num(Math.round(o.monthlySales))} a month`
      : 'No sales yet to measure cover by',
  );
  if (o.stockoutMonth !== null) {
    lines.push(
      `Runs out in month ${o.stockoutMonth} at that rate${o.gapBeforeDelivery ? ', before the next delivery' : ''}`,
    );
  }
  return lines;
}
