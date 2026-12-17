/**
 * Equipment finance: a lender pays for most of the tooling, secured on the tooling itself, so a
 * founder can reach cheap units without selling shares. The lender judges the business case on
 * the spot: an instant yes or no, no dice and no waiting month.
 */

import { approvalChance, BANK_APPETITE, buildBusinessCase, caseConcerns } from './businessCase';
import { moveCash } from './cashflow';
import { loanPayment } from './economics';
import { gbp } from './format';
import { canCommissionTooling, chosenMethod, commissionTooling } from './manufacturing';
import { addFeed, type GameState } from './state';

export const EQUIPMENT_LENDER = 'Equipment finance';
/** Share of the tooling cost paid up front. */
export const EQUIPMENT_DEPOSIT = 0.2;
export const EQUIPMENT_RATE = 0.09;
export const EQUIPMENT_TERM_MONTHS = 36;
/** The lender reads a case the way the bank does. */
export const EQUIPMENT_APPETITE = BANK_APPETITE;
/** The lender says yes when a case like yours stands at least this chance with a bank. */
export const EQUIPMENT_MIN_CHANCE = 0.5;

export interface EquipmentTerms {
  /** Paid now, in cash. */
  deposit: number;
  /** Borrowed from the lender. */
  amount: number;
  monthlyPayment: number;
  months: number;
}

/** What financing the chosen method's tooling would cost. */
export function equipmentTerms(s: GameState): EquipmentTerms {
  const cost = chosenMethod(s)?.toolingCost ?? 0;
  const deposit = Math.round(cost * EQUIPMENT_DEPOSIT);
  const amount = cost - deposit;
  return {
    deposit,
    amount,
    monthlyPayment: Math.round(loanPayment(amount, EQUIPMENT_RATE, EQUIPMENT_TERM_MONTHS)),
    months: EQUIPMENT_TERM_MONTHS,
  };
}

/**
 * The state the lender judges: the business as it would run on the new tooling, so the margin
 * comes from the tooled maker's estimate, not from small-batch stock already on the shelf.
 */
function toolingCase(s: GameState): GameState {
  const probe = structuredClone(s);
  probe.ops.stock = 0;
  probe.ops.stockValue = 0;
  probe.ops.orders = [];
  probe.stats.unitsOrdered = 0;
  return probe;
}

/** Why the tooling cannot be financed now, or null when the lender says yes. */
export function canFinanceTooling(s: GameState): string | null {
  const blocked = canCommissionTooling(s);
  // Paying outright needs all the cash; financing needs only the deposit.
  if (blocked && blocked !== 'Not enough cash') return blocked;
  if (s.ops.loans.some((l) => l.name === EQUIPMENT_LENDER)) {
    return 'You already have equipment finance';
  }
  const terms = equipmentTerms(s);
  if (s.ops.cash < terms.deposit) return `Not enough cash for the ${gbp(terms.deposit)} deposit`;
  const c = buildBusinessCase(toolingCase(s));
  if (approvalChance(c, EQUIPMENT_APPETITE) < EQUIPMENT_MIN_CHANCE) {
    const [first] = caseConcerns(c);
    return `The lender wants a stronger case${first ? `: ${first}` : ''}`;
  }
  return null;
}

/** Pay the deposit and borrow the rest of the tooling, repaid monthly. */
export function financeTooling(state: GameState): GameState {
  if (canFinanceTooling(state)) return state;
  const terms = equipmentTerms(state);
  // The lender pays the maker: borrow first, then the tooling is paid for in full.
  const s = structuredClone(state);
  moveCash(s, 'loanIn', terms.amount);
  s.ledger.funding += terms.amount;
  const paid = commissionTooling(s);
  if (paid === s) return state;
  paid.ops.loans.push({
    name: EQUIPMENT_LENDER,
    balance: terms.amount,
    annualRate: EQUIPMENT_RATE,
    monthlyPayment: terms.monthlyPayment,
    monthsLeft: terms.months,
    personalGuarantee: false,
  });
  addFeed(
    paid,
    `Financed the tooling: ${gbp(terms.deposit)} down, then ${gbp(terms.monthlyPayment)} a month for ${terms.months} months.`,
  );
  return paid;
}
