/**
 * Auto-reorder: a standing instruction to the maker. When stock and orders on the way cover
 * fewer months of recent sales than the threshold, order the same batch again, but only when
 * the cash covers the whole batch (deposit now, balance on delivery) and still leaves the VAT
 * owed so far, every bill due before the batch lands and a small buffer.
 */

import { scheduledBills } from './bills';
import { OVERHEAD_SELLING } from './economics';
import { canOrder, orderQuote, placeOrder } from './game';
import { leadTime } from './manufacturing';
import { gbp, num } from './format';
import type { AutoReorderSettings } from './growth';
import { addFeed, isLaunched, type GameState } from './state';

export const COVER_CHOICES = [1, 2, 3, 4, 6] as const;
/**
 * Cash auto-reorder always leaves in the bank on top of the batch and the bills: a month of
 * running costs and wages, plus one more for every month before the batch lands that the stock
 * on the shelf and on its way will not cover, since those months bring in no sales.
 */
export function autoReorderBuffer(s: GameState): number {
  const lead = leadTime(s);
  const lands = s.ops.month + lead;
  const monthly = salesRate(s);
  const arriving = s.ops.orders
    .filter((o) => o.arrivesMonth < lands)
    .reduce((n, o) => n + o.qty, 0);
  const units = s.ops.stock + arriving;
  const covered = monthly > 0 ? units / monthly : units > 0 ? Infinity : 0;
  const bare = Math.max(0, Math.ceil(lead - covered));
  return (OVERHEAD_SELLING + s.ops.payroll) * (1 + bare);
}

/**
 * Cash a standing order must leave untouched: VAT collected so far (the tax office's money)
 * and every known bill due up to the month the batch would land.
 */
export function autoReorderReserve(s: GameState): number {
  const lands = s.ops.month + leadTime(s);
  const bills = scheduledBills(s).filter((b) => b.month <= lands);
  // The open quarter's VAT estimate already includes the VAT collected so far.
  const vatInBills = bills.some((b) => b.kind === 'vat' && b.estimated);
  const due = bills.reduce((sum, b) => sum + b.amount, 0);
  return due + (vatInBills ? 0 : s.ops.vatCollected);
}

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

/**
 * Average units sold a month over the last three months since launch that had stock to sell:
 * months that sold something or ended with stock left. A month with nothing on the shelf sold
 * nothing for want of stock, not of buyers, so counting it (or a month before launch) would make
 * stock look like it lasts far longer than it will, and an empty shelf look like no sales at all.
 */
export function salesRate(s: GameState): number {
  const launch = s.stats.launchMonth;
  if (launch === null) return 0;
  const recent = s.history
    .filter((h) => h.month >= launch && (h.unitsSold > 0 || h.stock > 0))
    .slice(-3);
  return recent.reduce((sum, h) => sum + h.unitsSold, 0) / Math.max(1, recent.length);
}

/** Months of recent sales that stock and orders on the way would cover. */
export function monthsOfCover(s: GameState): number {
  const onOrder = s.ops.orders.reduce((n, o) => n + o.qty, 0);
  const monthly = salesRate(s);
  if (monthly <= 0) return s.ops.stock + onOrder > 0 ? Infinity : 0;
  return (s.ops.stock + onOrder) / monthly;
}

/**
 * Stock too low to wait another month: a batch ordered next month may land after the shelf runs
 * dry, and the standing order will not place one this month. Skip-ahead stops on it and the
 * top bar warns on it.
 */
export function stockRunsShort(s: GameState): boolean {
  return monthsOfCover(s) < leadTime(s) + 1 && autoReorderBlock(s) !== null;
}

export interface StockOutlook {
  /** Units on the shelf now. */
  shelf: number;
  /** Batches on the way, earliest first, each landing at the end of `month`. */
  onOrder: { qty: number; month: number }[];
  /** Average units sold a month over the last three months that had stock (`salesRate`). */
  monthlySales: number;
  /**
   * Months of recent sales the shelf and the orders cover (`monthsOfCover`), or the shelf alone
   * when it runs dry before the next delivery, so the cover never outlasts the stockout.
   */
  cover: number;
  /** Whether the shelf is empty now and nothing lands in time for this month's sales. */
  outOfStock: boolean;
  /** The month the stock runs out at recent sales, counting deliveries; null with no sales. */
  stockoutMonth: number | null;
  /** Whether that stockout comes before the next delivery (or with nothing on order). */
  gapBeforeDelivery: boolean;
}

/** Longest look ahead for the stockout month. */
const OUTLOOK_HORIZON = 60;

/** Stock left and how long it lasts at recent sales, or null before any stock is ordered. */
export function stockOutlook(s: GameState): StockOutlook | null {
  const { ops } = s;
  if (s.stats.unitsOrdered === 0 && ops.stock === 0 && ops.orders.length === 0) return null;
  const onOrder = ops.orders
    .map((o) => ({ qty: o.qty, month: o.arrivesMonth }))
    .sort((a, b) => a.month - b.month);
  const monthlySales = salesRate(s);
  let stockoutMonth: number | null = null;
  if (monthlySales > 0) {
    // Deliveries land before the month's sales, as in the month step.
    let stock = ops.stock;
    for (let m = ops.month; m < ops.month + OUTLOOK_HORIZON; m++) {
      stock += onOrder.filter((o) => o.month === m).reduce((n, o) => n + o.qty, 0);
      stock -= monthlySales;
      if (stock <= 0) {
        stockoutMonth = m;
        break;
      }
    }
  }
  const next = onOrder[0]?.month ?? Infinity;
  const gapBeforeDelivery = stockoutMonth !== null && stockoutMonth < next;
  return {
    shelf: ops.stock,
    onOrder,
    monthlySales,
    // Orders that land after the shelf runs dry do not stop it running dry.
    cover: gapBeforeDelivery ? ops.stock / monthlySales : monthsOfCover(s),
    outOfStock: ops.stock === 0 && gapBeforeDelivery && stockoutMonth === ops.month,
    stockoutMonth,
    gapBeforeDelivery,
  };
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
  const reserve = autoReorderReserve(s);
  if (s.ops.cash < quote.total + reserve + autoReorderBuffer(s)) {
    return `Not enough cash for the batch (${gbp(quote.total)}) and the VAT and bills due before it lands (${gbp(reserve)})`;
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
