import { describe, expect, it } from 'vitest';
import { newGame } from './game';
import { analyse } from './postmortem';
import type { GameState } from './state';

function ended(status: 'won' | 'lost', luck: number): GameState {
  const s = newGame('sprig', 1);
  return { ...s, status, stats: { ...s.stats, lucks: [luck] } };
}

const KIND_DICE = 'Good decisions, and the dice were kind too.';
const EARNED = 'You earned this one: your luck was no better than average.';
const NOT_LUCK = "Your luck was average or better. The dice didn't sink you. The plan did.";
const LITTLE_UNLUCKY = 'A little unlucky, but the decisions mattered more.';
const BAD_LUCK = 'Bad luck played a real part. Check the lessons for what you could control.';

describe('post-mortem luck label and verdict', () => {
  it.each([
    [0.29, 'Unlucky', EARNED],
    [0.44, 'A bit unlucky', EARNED],
    [0.5, 'About average', EARNED],
    [0.55, 'About average', EARNED],
    [0.56, 'A bit lucky', KIND_DICE],
    [0.62, 'A bit lucky', KIND_DICE],
    [0.63, 'A bit lucky', KIND_DICE],
    [0.71, 'Lucky', KIND_DICE],
  ])('a win at luck %f reads "%s" and agrees with its verdict', (luck, label, verdict) => {
    const pm = analyse(ended('won', luck));
    expect(pm.luckLabel).toBe(label);
    expect(pm.verdict).toBe(verdict);
  });

  it.each([
    [0.29, 'Unlucky', BAD_LUCK],
    [0.3, 'A bit unlucky', LITTLE_UNLUCKY],
    [0.44, 'A bit unlucky', LITTLE_UNLUCKY],
    [0.45, 'About average', NOT_LUCK],
    [0.56, 'A bit lucky', NOT_LUCK],
    [0.62, 'A bit lucky', NOT_LUCK],
    [0.71, 'Lucky', NOT_LUCK],
  ])('a loss at luck %f reads "%s" and agrees with its verdict', (luck, label, verdict) => {
    const pm = analyse(ended('lost', luck));
    expect(pm.luckLabel).toBe(label);
    expect(pm.verdict).toBe(verdict);
  });

  it('never calls a win lucky while saying luck was no better than average', () => {
    for (let luck = 0; luck <= 1; luck += 0.01) {
      const pm = analyse(ended('won', luck));
      const lucky = pm.luckLabel.toLowerCase().includes('lucky') && !/unlucky/i.test(pm.luckLabel);
      expect(pm.verdict === KIND_DICE, `luck ${luck.toFixed(2)}: ${pm.luckLabel}`).toBe(lucky);
    }
  });

  it('has no luck to speak of when nothing sold', () => {
    const s = newGame('sprig', 1);
    const pm = analyse({ ...s, status: 'lost', stats: { ...s.stats, lucks: [] } });
    expect(pm.luckLabel).toBe('No sales yet');
    expect(pm.verdict).toBe('Luck never came into it: you never got to sell.');
  });
});
