import { describe, expect, it } from 'vitest';
import { labelRuns } from './chartMath';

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
