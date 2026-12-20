import { describe, expect, it } from 'vitest';
import { newGame } from './game';
import { startTargets } from './investorTargets';
import { ownershipBreakdown, ownershipHeadline } from './ownership';
import type { GameState } from './state';

/** Marta invests for `stake` of the company, as accepting her offer does. */
function withMarta(s: GameState, stake: number): GameState {
  const next = structuredClone(s);
  next.ownership *= 1 - stake;
  startTargets(next, [], { invested: 60_000, stake });
  return next;
}

describe('ownership headline', () => {
  it('shows from month 1 at 100%, with nobody else named', () => {
    const h = ownershipHeadline(newGame('sprig', 11));
    expect(h.text).toBe('You own 100% of your company.');
    expect(h.others).toEqual([]);
  });

  it('after one dilution names who holds the rest', () => {
    const h = ownershipHeadline(withMarta(newGame('sprig', 11), 0.29));
    expect(h.text).toBe('You own 71% of your company. Marta has 29%.');
    expect(h.others.map((o) => o.id)).toEqual(['marta']);
  });

  it('follows an anti-dilution penalty moving equity from you to Marta', () => {
    const s = withMarta(newGame('sprig', 11), 0.25);
    s.ownership -= 0.05;
    if (s.investor) s.investor.stake += 0.05;
    expect(ownershipHeadline(s).text).toBe('You own 70% of your company. Marta has 30%.');
  });

  it('rounds so the percents add up to 100', () => {
    const s = withMarta(newGame('sprig', 11), 1 / 3);
    const percents = ownershipBreakdown(s).map((h) => h.percent);
    expect(percents.reduce((a, b) => a + b, 0)).toBe(100);
    expect(ownershipHeadline(s).text).toBe('You own 67% of your company. Marta has 33%.');
  });

  it('leaves out a holder too small to show as a whole percent', () => {
    const s = withMarta(newGame('sprig', 11), 0.003);
    expect(ownershipHeadline(s).text).toBe('You own 100% of your company.');
  });
});

// Family as shareholders. Delete this block when family money stops coming as a stake.
describe('ownership with a family stake', () => {
  function withFamily(s: GameState, share: number, who = 'your parents'): GameState {
    const next = structuredClone(s);
    next.ownership *= 1 - share;
    if (next.investor) next.investor.stake *= 1 - share;
    next.funding.family = {
      amount: 10_000,
      terms: 'stake',
      share,
      who,
      whose: `${who}'`,
      month: next.ops.month,
    };
    return next;
  }

  it('names the family, with the right verb', () => {
    expect(ownershipHeadline(withFamily(newGame('sprig', 11), 0.1)).text).toBe(
      'You own 90% of your company. Your parents have 10%.',
    );
    expect(ownershipHeadline(withFamily(newGame('sprig', 11), 0.1, 'your aunt Rosa')).text).toBe(
      'You own 90% of your company. Your aunt Rosa has 10%.',
    );
  });

  it('lists Marta and family largest first, diluted by whoever came after', () => {
    // 67.5%, 25% and 7.5% would round to 68 + 25 + 8 = 101%: one half-point has to give.
    const s = withMarta(withFamily(newGame('sprig', 11), 0.1), 0.25);
    expect(ownershipBreakdown(s).map((h) => [h.id, h.percent])).toEqual([
      ['founder', 68],
      ['marta', 25],
      ['family', 7],
    ]);
  });
});
