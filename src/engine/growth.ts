/** State for the post-launch systems: a product upgrade, a hire, a marketplace listing and the auto-reorder setting. */

import type { Estimate } from './knowledge';

export interface UpgradeState {
  status: 'none' | 'building' | 'done';
  /** Month at whose end the upgrade is ready. */
  readyMonth: number;
  /** The true rise in what customers will pay (hidden truth), drawn when it is ready. */
  uplift: number | null;
  /** The player's estimate of 1 + the rise, from its first month on sale. */
  estimate: Estimate | null;
}

export interface AutoReorderSettings {
  /** Units per reorder. */
  qty: number;
  /** Reorder when stock and orders on the way cover fewer months of sales than this. */
  belowMonths: number;
}

export interface GrowthState {
  upgrade: UpgradeState;
  /** Month the helper was hired, if one was. */
  helperMonth: number | null;
  /** Month the shop was listed on the marketplace, if it was. */
  marketplaceMonth: number | null;
  autoReorder: AutoReorderSettings | null;
}

export function initialGrowth(): GrowthState {
  return {
    upgrade: { status: 'none', readyMonth: 0, uplift: null, estimate: null },
    helperMonth: null,
    marketplaceMonth: null,
    autoReorder: null,
  };
}

/** Average units sold a month over the last three months: what the player sees on the chart. */
export function recentSales(s: { history: readonly { unitsSold: number }[] }): number {
  const recent = s.history.slice(-3);
  return recent.reduce((sum, h) => sum + h.unitsSold, 0) / Math.max(1, recent.length);
}
