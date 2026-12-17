/**
 * What one sale is worth, on the player's own estimates. One figure for the factory cost of
 * a unit, used by the price panel, the warehouse and the business case alike, so they never
 * disagree about the same stock.
 */

import { MARKETPLACE_FEE, unitCostFor } from './economics';
import { orderSizes } from './manufacturing';
import type { GameState } from './state';
import { vatInPrice } from './vat';

/** Where the factory cost comes from: stock held, stock on its way, or an estimate. */
export type FactorySource = 'stock' | 'order' | 'estimate';

export interface FactoryCost {
  perUnit: number;
  source: FactorySource;
}

/** The order size the order dialog opens on, for estimates before anything is ordered. */
export function defaultOrderSize(s: GameState): number {
  const sizes = orderSizes(s);
  return sizes[1] ?? sizes[0] ?? 1_000;
}

/**
 * Factory cost of the next units you sell: the stock you hold, else the stock on its way,
 * else your estimate at the order dialog's default size.
 */
export function factoryCost(s: GameState): FactoryCost {
  const { ops } = s;
  if (ops.stock > 0) return { perUnit: ops.stockValue / ops.stock, source: 'stock' };
  const units = ops.orders.reduce((n, o) => n + o.qty, 0);
  if (units > 0) {
    const value = ops.orders.reduce((v, o) => v + o.qty * o.unitCost, 0);
    return { perUnit: value / units, source: 'order' };
  }
  return {
    perUnit: unitCostFor(defaultOrderSize(s), s.knowledge.unitCost.median),
    source: 'estimate',
  };
}

export interface UnitEconomics {
  price: number;
  /** Refunds on units that come back, per unit sold. */
  returns: number;
  /** VAT in the price kept after refunds (0 before registration). */
  vat: number;
  factory: number;
  factorySource: FactorySource;
  shipping: number;
  /** The marketplace's fee, averaged over all online sales (0 when not selling there). */
  marketplace: number;
  /** What a sale leaves after VAT, returns, factory, shipping and marketplace fees: before ads and overhead. */
  margin: number;
}

/** Where the price of one unit sold online goes, on your estimate of the defect rate. */
export function unitEconomics(s: GameState, defect = s.knowledge.defect.median): UnitEconomics {
  const { price, vatRate, shippingPerUnit, marketplaceShare } = s.ops;
  const returns = price * defect;
  const vat = vatRate > 0 ? vatInPrice(price - returns, vatRate) : 0;
  const factory = factoryCost(s);
  const marketplace = (price - returns) * marketplaceShare * MARKETPLACE_FEE;
  return {
    price,
    returns,
    vat,
    factory: factory.perUnit,
    factorySource: factory.source,
    shipping: shippingPerUnit,
    marketplace,
    margin: price - returns - vat - factory.perUnit - shippingPerUnit - marketplace,
  };
}
