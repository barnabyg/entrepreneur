import { describe, expect, it } from 'vitest';
import { barFraction, labelRuns, logFraction } from './chartMath';

describe('labelRuns', () => {
  it('labels a run of identical monthly bills once, with a count', () => {
    const labels = labelRuns([
      { month: 5, text: '−£465' },
      { month: 6, text: '−£465' },
      { month: 7, text: '−£465' },
      { month: 8, text: '−£13k' },
      { month: 9, text: '−£465' },
    ]);
    expect(labels).toEqual([3, 0, 0, 1, 1]);
  });

  it('starts a new run after a gap in months', () => {
    expect(
      labelRuns([
        { month: 3, text: '−£2k' },
        { month: 6, text: '−£2k' },
      ]),
    ).toEqual([1, 1]);
  });
});

describe('barFraction', () => {
  it('fills past the threshold marker once sales cross it', () => {
    // Issue #49: £89k of sales against an £85k threshold drew a bar about 20% full.
    const scale = Math.max(89_000, 85_000);
    expect(barFraction(89_000, scale)).toBe(1);
    expect(barFraction(85_000, scale)).toBeCloseTo(0.955, 3);
  });

  it('orders bars by their figures, drawing a loss by its size', () => {
    const margins = [12, 17, 12, -5];
    const span = Math.max(...margins.map(Math.abs));
    const widths = margins.map((m) => barFraction(m, span));
    expect(widths).toEqual([12 / 17, 1, 12 / 17, 5 / 17]);
  });

  it('caps at a full bar and draws nothing on an empty scale', () => {
    expect(barFraction(150, 100)).toBe(1);
    expect(barFraction(5, 0)).toBe(0);
    expect(barFraction(Number.NaN, 10)).toBe(0);
  });
});

describe('logFraction', () => {
  it('places values on a log axis and clamps to its ends', () => {
    expect(logFraction(10, 1, 100)).toBeCloseTo(0.5);
    expect(logFraction(1, 1, 100)).toBe(0);
    expect(logFraction(1000, 1, 100)).toBe(1);
    expect(logFraction(0, 1, 100)).toBe(0);
  });
});
