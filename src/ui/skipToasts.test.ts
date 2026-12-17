import { describe, expect, it } from 'vitest';
import type { SkipResult } from '../engine/skipAhead';
import type { GameEvent, MonthReport, ResearchResult } from '../engine/state';
import { fitToasts, skipToasts } from './skipToasts';

function news(title: string): GameEvent {
  return {
    title,
    body: `${title}.`,
    tone: 'neutral',
    character: 'press',
    tier: 'toast',
  } as GameEvent;
}

function month(events: GameEvent[], research: ResearchResult[] = []): MonthReport {
  return { events, research } as unknown as MonthReport;
}

const counter = () => {
  let n = 0;
  return () => n++;
};

describe('skip notifications', () => {
  it('keep research results from the months skipped', () => {
    const survey: ResearchResult = {
      fact: 'wtp',
      before: { median: 40, sigma: 0.4, source: 'Gut feeling' },
      after: { median: 42, sigma: 0.1, source: 'Customer survey' },
    };
    const result = {
      reports: [month([], [survey]), month([])],
      reason: 'x',
    } as unknown as SkipResult;
    const titles = skipToasts(result, counter()).map((t) => t.title);
    expect(titles).toContain('Customer survey: results');
  });

  it('fold what does not fit into one "more updates" toast that names every item', () => {
    const items = skipToasts(
      {
        reports: [
          ...Array.from({ length: 12 }, (_, i) => month([news(`News ${String(i)}`)])),
          month([]),
        ],
        reason: 'x',
      } as unknown as SkipResult,
      counter(),
    );
    const fitted = fitToasts(items, 6, counter());
    expect(fitted).toHaveLength(6);
    const more = fitted.at(-1);
    expect(more?.title).toBe('8 more updates');
    // Nothing is lost: every title is shown or listed in the fold.
    const seen = [...fitted.slice(0, -1).map((t) => t.title), ...(more?.more ?? [])];
    for (const t of items) expect(seen).toContain(t.title);
  });

  it('keep folded titles when folded again', () => {
    const first = fitToasts(
      Array.from({ length: 8 }, (_, i) => ({ ...news(`Old ${String(i)}`), id: i })),
      3,
      counter(),
    );
    const again = fitToasts([{ ...news('New'), id: 99 }, ...first], 3, counter());
    expect(again.at(-1)?.title).toBe('7 more updates');
    expect(again.at(-1)?.more).toContain('Old 7');
  });

  it('leave a short list alone', () => {
    const few = [{ ...news('A'), id: 1 }];
    expect(fitToasts(few, 6, counter())).toEqual(few);
  });
});
