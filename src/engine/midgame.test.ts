import { describe, expect, it } from 'vitest';
import { careful, reckless, type Strategy } from './bots';
import { endMonth, newGame } from './game';
import { PRODUCTS } from './products';
import type { GameEvent } from './state';

/** Every event a bot meets in a full run, in order. */
function eventsOfRun(strategy: Strategy, productId: string, seed: number): GameEvent[] {
  const seen: GameEvent[] = [];
  let s = newGame(productId, seed);
  while (s.status === 'playing') {
    const { state, report } = endMonth(strategy(s));
    seen.push(...report.events);
    s = state;
  }
  return seen;
}

describe('event variety', () => {
  it('never shows the same event text twice within six months', () => {
    for (const strategy of [careful, reckless]) {
      for (const p of PRODUCTS) {
        for (let seed = 1; seed <= 12; seed++) {
          const last = new Map<string, number>();
          for (const e of eventsOfRun(strategy, p.id, seed)) {
            // The reckless bot asks the bank again every month: each "no" answers a new request.
            if (strategy === reckless && e.kind === 'bankRejected') continue;
            const text = `${e.title}\n${e.body}`;
            const before = last.get(text);
            if (before !== undefined) expect(e.month - before, text).toBeGreaterThanOrEqual(6);
            last.set(text, e.month);
          }
        }
      }
    }
  });

  it('tells a recurring event differently each time it comes back', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const cuts = eventsOfRun(careful, 'sprig', seed).filter((e) => e.kind === 'competitorCut');
      expect(new Set(cuts.map((e) => e.body)).size).toBe(cuts.length);
    }
  });

  it('draws the order of the undercut tellings at random, so the harshest is not always last', () => {
    const firsts = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const cuts = eventsOfRun(careful, 'sprig', seed).filter((e) => e.kind === 'competitorCut');
      if (cuts[0]) firsts.add(cuts[0].data.appeal ?? 0);
    }
    expect(firsts.size).toBeGreaterThan(1);
  });
});
