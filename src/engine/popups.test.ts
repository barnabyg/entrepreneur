import { describe, expect, it } from 'vitest';
import { careful } from './bots';
import { blockingEvents, endMonth, newGame, respond } from './game';
import { PRODUCTS } from './products';
import type { GameState } from './state';

/** A month in which four systems all want a full pop-up at once. */
function busyMonth(): GameState {
  const s = structuredClone(newGame('sprig', 4));
  const m = s.ops.month;
  s.design.material = 'glass';
  s.design.method = 'injection';
  s.design.tooling = { status: 'building', method: 'injection', readyMonth: m };
  const app = {
    amount: 25_000,
    appliedMonth: m,
    decideMonth: m,
    chance: 1,
    precision: 1,
    concerns: [],
    status: 'pending' as const,
    roll: null,
  };
  s.funding.applications.push({ ...app, kind: 'grant' }, { ...app, kind: 'bank' });
  // Enough traction for the shop chain's offer.
  s.ops.cumulativeSold = 400;
  return s;
}

describe('pop-up budget', () => {
  it('shows at most two full pop-ups after a month, whatever raised them', () => {
    for (const p of PRODUCTS) {
      for (let seed = 1; seed <= 15; seed++) {
        let s = newGame(p.id, seed);
        while (s.status === 'playing') {
          s = endMonth(careful(s)).state;
          expect(blockingEvents(s).length).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it('demotes extra moments to notifications and defers extra decisions', () => {
    const { state, report } = endMonth(busyMonth());
    expect(blockingEvents(state)).toHaveLength(2);
    const kinds = report.events.map((e) => e.kind);
    expect(kinds).toEqual(
      expect.arrayContaining(['toolingReady', 'grantApproved', 'bankOffer', 'retailOffer']),
    );
    // Both decisions come first; the moments become notifications.
    expect(blockingEvents(state).map((e) => e.kind)).toEqual(
      expect.arrayContaining(['bankOffer', 'retailOffer']),
    );
    expect(report.events.find((e) => e.kind === 'toolingReady')?.tier).toBe('toast');
  });

  it('brings a deferred decision back the next month', () => {
    const s = busyMonth();
    // A year of sales just past the VAT threshold: a third decision in the same month.
    s.ops.month = 13;
    s.tax.vat.sales = Array.from({ length: 12 }, () => 8_000);
    for (const a of s.funding.applications) a.decideMonth = a.appliedMonth = 13;
    s.design.tooling.readyMonth = 13;
    const result = endMonth(s);
    const report = result.report;
    let state = result.state;
    const decisions = report.events.filter((e) => e.choices.length > 0);
    expect(decisions.length).toBe(3);
    const shown = blockingEvents(state).map((e) => e.id);
    expect(shown).toHaveLength(2);
    const deferred = decisions.find((e) => !shown.includes(e.id));
    for (const e of blockingEvents(state)) state = respond(state, e.id, 'decline');
    const next = endMonth(state).state;
    expect(blockingEvents(next).map((e) => e.id)).toContain(deferred?.id);
  });
});
