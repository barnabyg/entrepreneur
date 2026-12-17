/**
 * Auto-reorder: a standing instruction to the maker. When stock and orders on the way cover
 * fewer months of recent sales than the threshold, order the same batch again, but only when
 * the cash covers the whole batch (deposit now, balance on delivery).
 */

import { canOrder, orderQuote, placeOrder } from './game';
import { gbp, num } from './format';
import { recentSales, type AutoReorderSettings } from './growth';
import { addFeed, isLaunched, type GameState } from './state';

export const COVER_CHOICES = [1, 2, 3, 4, 6] as const;

/** Turn auto-reorder on with these settings, or off with `null`. */
export function setAutoReorder(state: GameState, settings: AutoReorderSettings | null): GameState {
  const s = structuredClone(state);
  s.growth.autoReorder = settings;
  addFeed(
    s,
    settings
      ? `Auto-reorder on: ${num(settings.qty)} units when stock covers under ${settings.belowMonths} months.`
      : 'Auto-reorder off.',
  );
  return s;
}

/** Months of recent sales that stock and orders on the way would cover. */
export function monthsOfCover(s: GameState): number {
  const onOrder = s.ops.orders.reduce((n, o) => n + o.qty, 0);
  const monthly = recentSales(s);
  if (monthly <= 0) return s.ops.stock + onOrder > 0 ? Infinity : 0;
  return (s.ops.stock + onOrder) / monthly;
}

/** Why auto-reorder would not order now, or null when it would. */
export function autoReorderBlock(s: GameState): string | null {
  const a = s.growth.autoReorder;
  if (!a) return 'Auto-reorder is off';
  if (!isLaunched(s)) return 'Not on sale yet';
  if (monthsOfCover(s) >= a.belowMonths) return 'Enough stock';
  const blocked = canOrder(s, a.qty);
  if (blocked) return blocked;
  const quote = orderQuote(s, a.qty);
  if (s.ops.cash < quote.total) {
    return `Not enough cash for the whole batch (${gbp(quote.total)})`;
  }
  return null;
}

/** Month step (after events, last): place the standing order when it is due. */
export function stepAutoReorder(s: GameState): void {
  const a = s.growth.autoReorder;
  if (!a || !isLaunched(s) || monthsOfCover(s) >= a.belowMonths) return;
  const blocked = autoReorderBlock(s);
  if (blocked) {
    addFeed(
      s,
      `Auto-reorder could not order ${num(a.qty)} units: ${blocked.toLowerCase()}.`,
      'bad',
    );
    return;
  }
  Object.assign(s, placeOrder(s, a.qty));
  addFeed(s, `Auto-reorder placed an order for ${num(a.qty)} units.`);
}
