import { describe, expect, it } from 'vitest';
import { chooseMaterial } from './design';
import {
  canFinanceTooling,
  EQUIPMENT_DEPOSIT,
  EQUIPMENT_LENDER,
  EQUIPMENT_RATE,
  EQUIPMENT_TERM_MONTHS,
  equipmentTerms,
  financeTooling,
} from './equipment';
import { loanPayment } from './economics';
import { quitDayJob } from './funding';
import { buildPrototype, endMonth, newGame } from './game';
import { chooseMethod, chosenMethod, commissionTooling } from './manufacturing';
import type { GameState } from './state';

function advance(s: GameState, n: number): GameState {
  let state = s;
  for (let i = 0; i < n; i++) state = endMonth(state).state;
  return state;
}

/** Every estimate tested and tight, so a lender takes the case seriously. */
function tested(s: GameState): GameState {
  for (const k of Object.values(s.knowledge)) {
    k.source = 'Customer survey';
    k.sigma = 0.02;
  }
  return s;
}

/** Glass Sprig, prototype done, injection moulding chosen, `cash` in the bank. */
function ready(cash: number, evidence = true): GameState {
  let s = chooseMaterial(quitDayJob(newGame('sprig', 3)), 'glass');
  s.ops.cash = 100_000;
  s = advance(buildPrototype(s), 4);
  s = chooseMethod(s, 'injection');
  s.ops.cash = cash;
  return evidence ? tested(s) : s;
}

const toolingCost = (s: GameState) => chosenMethod(s)?.toolingCost ?? 0;

describe('equipment finance', () => {
  it('pays a deposit now and borrows the rest of the tooling, secured on the tooling', () => {
    const s = ready(10_000);
    const cost = toolingCost(s);
    const terms = equipmentTerms(s);
    expect(terms.deposit).toBe(Math.round(cost * EQUIPMENT_DEPOSIT));
    expect(terms.amount).toBe(cost - terms.deposit);
    expect(terms.monthlyPayment).toBe(
      Math.round(loanPayment(terms.amount, EQUIPMENT_RATE, EQUIPMENT_TERM_MONTHS)),
    );

    const after = financeTooling(s);
    expect(after.ops.cash).toBe(10_000 - terms.deposit);
    expect(after.design.tooling.status).toBe('building');
    expect(after.ops.loans).toEqual([
      {
        name: EQUIPMENT_LENDER,
        balance: terms.amount,
        annualRate: EQUIPMENT_RATE,
        monthlyPayment: terms.monthlyPayment,
        monthsLeft: EQUIPMENT_TERM_MONTHS,
        personalGuarantee: false,
      },
    ]);
    // The full cost is development spend; the financed part is money borrowed.
    expect(after.ledger.prototype - s.ledger.prototype).toBe(cost);
    expect(after.ledger.funding - s.ledger.funding).toBe(terms.amount);
  });

  it('is repaid monthly through the ordinary loan step', () => {
    const s = financeTooling(ready(10_000));
    const next = endMonth(s).state;
    const loan = next.ops.loans.find((l) => l.name === EQUIPMENT_LENDER);
    expect(loan?.monthsLeft).toBe(EQUIPMENT_TERM_MONTHS - 1);
    expect(loan?.balance).toBeLessThan(s.ops.loans[0]?.balance ?? 0);
  });

  it('works when cash covers the deposit but not the tooling', () => {
    const s = ready(toolingCost(ready(0)) * EQUIPMENT_DEPOSIT + 100);
    expect(commissionTooling(s)).toBe(s);
    expect(canFinanceTooling(s)).toBeNull();
  });

  it('needs the deposit in cash', () => {
    expect(canFinanceTooling(ready(100))).toMatch(/deposit/i);
  });

  it('turns down guesswork, giving the business case concerns as the reason', () => {
    const reason = canFinanceTooling(ready(50_000, false));
    expect(reason).toMatch(/lender/i);
    expect(financeTooling(ready(50_000, false)).ops.loans).toEqual([]);
  });

  it('needs a prototype and a method with tooling, and lends once a run', () => {
    expect(canFinanceTooling(tested(newGame('sprig', 3)))).not.toBeNull();
    expect(canFinanceTooling(chooseMethod(ready(50_000), 'smallBatch'))).toMatch(/no tooling/i);
    const financed = financeTooling(ready(50_000));
    expect(canFinanceTooling(chooseMethod(financed, 'overseas'))).toMatch(/already/i);
  });
});

describe('the lender', () => {
  it('judges the margin on the tooled maker, not on small-batch stock already held', () => {
    const s = ready(50_000);
    // A shelf of dear small-batch units would make the case look loss-making.
    s.ops.stock = 200;
    s.ops.stockValue = 200 * 1_000;
    s.stats.unitsOrdered = 200;
    expect(canFinanceTooling(s)).toBeNull();
  });
});
