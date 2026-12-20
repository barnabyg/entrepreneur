import { describe, expect, it } from 'vitest';
import { careful, reckless, type Strategy } from './bots';
import { endMonth, MAX_MONTHS, newGame } from './game';
import type { GameState } from './state';

function run(strategy: Strategy, productId: string, seed: number, months = 99): GameState[] {
  const states: GameState[] = [];
  let s = newGame(productId, seed);
  while (s.status === 'playing' && states.length < months) {
    s = strategy(s);
    states.push(s);
    s = endMonth(s).state;
  }
  states.push(s);
  return states;
}

describe('careful bot', () => {
  it('researches before it settles the design', () => {
    const states = run(careful, 'sprig', 3, 4);
    const chose = states.find((s) => s.design.material !== null);
    expect(chose?.knowledge.wtp.source).toBe('Customer survey');
    expect(states[0]?.design.material).toBeNull();
  });

  it('applies for the grant with a researched business case', () => {
    const end = run(careful, 'sprig', 3).at(-1);
    const grant = end?.funding.applications.find((a) => a.kind === 'grant');
    expect(grant?.precision).toBeGreaterThan(0.5);
  });

  it('pays its tax bills', () => {
    const end = run(careful, 'sprig', 9).at(-1);
    expect(end?.status).toBe('won');
    const due = end?.tax.bills.filter((b) => b.kind === 'profit' && b.dueMonth <= MAX_MONTHS);
    expect(due?.length).toBeGreaterThan(0);
    expect(due?.every((b) => b.status === 'paid')).toBe(true);
  });

  it('borrows from the bank in some worlds, when its case is sound', () => {
    const borrowers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter(
      (seed) => run(careful, 'snug', seed).at(-1)?.stats.loanTaken,
    );
    expect(borrowers.length).toBeGreaterThan(0);
  });
});

describe('reckless bot', () => {
  it('guesses: no research, the first material, a mould at once', () => {
    const states = run(reckless, 'lumo', 2);
    expect(states.every((s) => s.stats.researchSpend === 0)).toBe(true);
    expect(states[1]?.design.material).toBe('abs');
    expect(states.find((s) => s.design.firstTooling)?.design.firstTooling?.demandUntested).toBe(
      true,
    );
  });
});
