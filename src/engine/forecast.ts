/** Monte Carlo forecasts drawn from the player's beliefs, never from the hidden truth. */

import type { ScheduledBill } from './bills';
import { OVERHEAD_SELLING, simulateMonth, type Ops } from './economics';
import { isProfitable } from './family';
import { floorIn, type AdFloor } from './investorTargets';
import { sampleFacts, type Knowledge } from './knowledge';
import { normal, percentile, stream } from './rng';
import { endsQuarter, VAT_DUE_DELAY } from './vat';

export interface FanPoint {
  month: number;
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
}

/**
 * Cash over the next months under the current plan, as percentile bands.
 * `bills` that `simulateMonth` does not already pay (`simulated: false`) are taken off every path
 * from their month on. VAT collected on each path is paid the month after its quarter ends,
 * as the tax office bills it. `adFloor` is Marta's minimum ad budget: charged every month up to
 * `untilMonth`, even with no stock, as the real month charges it. The forecast assumes it runs to
 * term, since lifting it early depends on a checkpoint not yet met. `familyOwed` is family money
 * not yet asked for: on each path it is paid as a lump sum the month after that path first turns
 * profitable (`isProfitable`, seeded with `profits`, the operating profit of months played).
 */
export function forecastCash(
  ops: Ops,
  knowledge: Knowledge,
  seed: number,
  months = 6,
  samples = 160,
  bills: readonly ScheduledBill[] = [],
  adFloor: Pick<AdFloor, 'amount' | 'untilMonth'> | null = null,
  familyOwed: { amount: number; profits: readonly number[] } | null = null,
): FanPoint[] {
  const extra = Array.from({ length: months }, (_, m) =>
    bills
      .filter((b) => !b.simulated && b.month <= ops.month + m)
      .reduce((sum, b) => sum + b.amount, 0),
  );
  const paths: number[][] = Array.from({ length: months }, () => []);
  for (let i = 0; i < samples; i++) {
    const rng = stream(seed, 'forecast', ops.month, i);
    const facts = sampleFacts(knowledge, rng);
    const sim = structuredClone(ops);
    const vatBills: { month: number; amount: number }[] = [];
    const profits = [...(familyOwed?.profits ?? [])];
    let familyDue = false;
    let familyPaid = familyOwed === null || familyOwed.amount <= 0;
    for (let m = 0; m < months; m++) {
      const month = sim.month;
      if (familyDue && !familyPaid) {
        sim.cash -= familyOwed?.amount ?? 0;
        familyPaid = true;
      }
      const r = simulateMonth(sim, facts, normal(rng), normal(rng), floorIn(adFloor, month));
      if (!familyPaid) {
        profits.push(r.operatingProfit);
        familyDue = isProfitable(profits);
      }
      // The same quarter rule as the tax office's: billed at quarter end, paid later.
      for (const bill of vatBills) if (bill.month === month) sim.cash -= bill.amount;
      if (endsQuarter(month)) {
        vatBills.push({ month: month + VAT_DUE_DELAY, amount: sim.vatCollected });
        sim.vatCollected = 0;
      }
      paths[m]?.push(sim.cash - (extra[m] ?? 0));
    }
  }
  return paths.map((values, m) => {
    const sorted = [...values].sort((a, b) => a - b);
    return {
      month: ops.month + m,
      p5: percentile(sorted, 0.05),
      p25: percentile(sorted, 0.25),
      p50: percentile(sorted, 0.5),
      p75: percentile(sorted, 0.75),
      p95: percentile(sorted, 0.95),
    };
  });
}

/** First forecast month whose middle estimate is below zero, or null if none is. */
export function outOfCashMonth(fan: readonly FanPoint[]): number | null {
  return fan.find((f) => f.p50 < 0)?.month ?? null;
}

export interface SalesForecast {
  /** Units sold in the month, ascending. */
  samples: number[];
  /** Units needed for the month's sales to cover its running costs. */
  breakEven: number;
}

/** Units sold in one selling month if `qty` units at `unitCost` were in stock. */
export function forecastSellingMonth(
  ops: Ops,
  knowledge: Knowledge,
  seed: number,
  qty: number,
  unitCost: number,
  samples = 400,
): SalesForecast {
  const results: number[] = [];
  for (let i = 0; i < samples; i++) {
    const rng = stream(seed, 'launchForecast', ops.month, qty, i);
    const facts = sampleFacts(knowledge, rng);
    const sim = structuredClone(ops);
    sim.orders = [];
    sim.stock = qty;
    sim.stockValue = qty * unitCost;
    sim.owedUnits = 0;
    const r = simulateMonth(sim, facts, normal(rng), normal(rng));
    results.push(r.unitsWeb + r.unitsRetail);
  }
  results.sort((a, b) => a - b);
  return { samples: results, breakEven: breakEvenUnits(ops, unitCost) };
}

export function breakEvenUnits(ops: Ops, unitCost: number): number {
  const margin = ops.price - unitCost - ops.shippingPerUnit;
  if (margin <= 0) return Infinity;
  return Math.ceil((OVERHEAD_SELLING + ops.adBudget) / margin);
}
