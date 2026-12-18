import { describe, expect, it } from 'vitest';
import { midSentence } from './format';
import { PRODUCTS } from './products';

describe('midSentence', () => {
  it('lowercases an ordinary name', () => {
    expect(midSentence('Aluminium')).toBe('aluminium');
    expect(midSentence('Recycled plastic')).toBe('recycled plastic');
  });

  it('keeps an acronym in capitals', () => {
    expect(midSentence('ABS plastic')).toBe('ABS plastic');
  });

  it('reads naturally for every material of every product', () => {
    const names = PRODUCTS.flatMap((p) => p.materials.map((m) => midSentence(m.name)));
    expect(names).toEqual([
      'recycled plastic',
      'glass',
      'ceramic',
      'ABS plastic',
      'aluminium',
      'silicone',
      'gel pad',
      'bamboo fibre',
      'recycled mesh',
    ]);
  });
});
