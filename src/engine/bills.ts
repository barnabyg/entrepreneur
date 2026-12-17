/** Known future outflows: the bills the player can already see coming. */

import type { GameState } from './state';
import { taxCalendar } from './tax';

export type BillKind = 'stock' | 'loan' | 'tax' | 'vat';

export interface ScheduledBill {
  /** Month in which the bill is paid. */
  month: number;
  /** Euros going out (positive). */
  amount: number;
  kind: BillKind;
  label: string;
  /** True when the amount is an estimate that may change (e.g. tax on profits not yet made). */
  estimated: boolean;
  /**
   * True when `simulateMonth` already pays this bill, so forecasts must not subtract it again.
   * Bills held outside `Ops` (tax, VAT) are `false` and are subtracted by `forecastCash`.
   */
  simulated: boolean;
}

/** Every known future bill, sorted by month. Later systems (tax, VAT) add their sources here. */
export function scheduledBills(state: GameState): ScheduledBill[] {
  const { ops } = state;
  const bills: ScheduledBill[] = [];
  for (const order of ops.orders) {
    bills.push({
      month: Math.max(order.arrivesMonth, ops.month),
      amount: order.balanceDue,
      kind: 'stock',
      label: 'Stock balance',
      estimated: false,
      simulated: true,
    });
  }
  for (const loan of ops.loans) {
    for (let i = 0; i < loan.monthsLeft; i++) {
      bills.push({
        month: ops.month + i,
        amount: loan.monthlyPayment,
        kind: 'loan',
        label: `${loan.name} repayment`,
        estimated: false,
        simulated: true,
      });
    }
  }
  for (const entry of taxCalendar(state)) {
    if (entry.amount <= 0 || entry.month < ops.month) continue;
    bills.push({
      month: entry.month,
      amount: entry.amount,
      kind: entry.kind === 'vat' ? 'vat' : 'tax',
      label: entry.estimated ? `${entry.label} (estimate)` : entry.label,
      estimated: entry.estimated,
      // The quarter in progress is accrued in `Ops` and settled by the forecast itself.
      simulated: entry.kind === 'vat' && entry.estimated,
    });
  }
  return bills.sort((a, b) => a.month - b.month);
}
