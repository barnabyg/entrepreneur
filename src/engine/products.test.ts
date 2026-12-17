import { describe, expect, it } from 'vitest';
import { hunchCosts, productById } from './products';

describe('the hunch on the idea card', () => {
  it('states the cost of a first small batch, not just the cost at scale', () => {
    // Snug: a £21 gut-feeling base cost. A small batch of 250 is dear (×1.3 for the
    // workshop, ×1.23 for so few units); 5,000 from an overseas factory is cheap (×0.6, ×0.79).
    const h = hunchCosts(productById('snug'));
    expect(h.firstBatch.qty).toBe(250);
    expect(h.firstBatch.method).toBe('smallBatch');
    expect(h.firstBatch.unitCost).toBeCloseTo(33.61, 1);
    expect(h.atScale.qty).toBe(5000);
    expect(h.atScale.method).toBe('overseas');
    expect(h.atScale.unitCost).toBeCloseTo(9.9, 1);
  });

  it('says what the cost at scale needs first: the tooling and the smallest order', () => {
    // Snug overseas: tooling at 60% of the £14,000 mould, rounded to £500; orders from 2,500.
    const h = hunchCosts(productById('snug'));
    expect(h.atScale.tooling).toBe(8_500);
    expect(h.atScale.minOrder).toBe(2_500);
    expect(h.firstBatch.tooling).toBe(0);
  });

  it('plots the cheapest way to make each batch size, falling with volume', () => {
    const curve = hunchCosts(productById('sprig')).curve;
    expect(curve.map((p) => p.qty)).toEqual([100, 250, 500, 1000, 2500, 5000, 10000]);
    expect(curve.map((p) => p.method)).toEqual([
      'smallBatch',
      'smallBatch',
      'smallBatch',
      'injection',
      'overseas',
      'overseas',
      'overseas',
    ]);
    for (const [i, p] of curve.entries()) {
      if (i > 0) expect(p.unitCost).toBeLessThan(curve[i - 1]?.unitCost ?? Infinity);
    }
  });
});
