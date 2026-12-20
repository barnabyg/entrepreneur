import { describe, expect, it } from 'vitest';
import { careful } from './bots';
import { MARKETPLACE_FEE } from './economics';
import { endMonth, newGame, respond } from './game';
import {
  MARKETPLACE_MIN_RATING,
  MARKETPLACE_SETUP,
  MARKETPLACE_SHARE,
  marketplaceOutlook,
} from './marketplace';
import { PRODUCTS } from './products';
import type { GameState } from './state';
import { unitEconomics } from './unitEconomics';

/** Play the careful bot until the marketplace invitation waits for an answer. */
function untilInvited(productId = 'sprig', seeds = 20): GameState {
  for (let seed = 1; seed <= seeds; seed++) {
    let s = newGame(productId, seed);
    while (s.status === 'playing') {
      s = endMonth(careful(s)).state;
      if (s.inbox.some((e) => e.kind === 'marketplaceOffer')) return s;
    }
  }
  throw new Error(`No marketplace offer in ${String(seeds)} seeds`);
}

function invitation(s: GameState) {
  const e = s.inbox.find((x) => x.kind === 'marketplaceOffer');
  if (!e) throw new Error('No marketplace offer waiting');
  return e;
}

describe('selling on the marketplace', () => {
  it('comes once a run at most, to a stocked shop selling for two months, on a month with no other decision', () => {
    let offers = 0;
    for (const p of PRODUCTS) {
      for (let seed = 1; seed <= 20; seed++) {
        let s = newGame(p.id, seed);
        let count = 0;
        while (s.status === 'playing') {
          const { state, report } = endMonth(careful(s));
          s = state;
          const offer = report.events.find((e) => e.kind === 'marketplaceOffer');
          if (!offer) continue;
          count++;
          expect(s.ops.stock).toBeGreaterThan(0);
          expect(s.ops.reputation).toBeGreaterThanOrEqual(MARKETPLACE_MIN_RATING);
          for (const h of s.history.slice(-2)) expect(h.unitsSold).toBeGreaterThan(0);
          expect(report.events.filter((e) => e.choices.length > 0)).toHaveLength(1);
          expect(offer.body).toMatch(/end of the run/);
        }
        expect(count).toBeLessThanOrEqual(1);
        offers += count;
      }
    }
    // It reaches about a third of careful runs: the rest never get a stocked shop selling for two
    // months, more of them since the first batch is funded without Marta (#62).
    expect(offers).toBeGreaterThan(12);
  });

  it('takes its fee on the sales through it, books it as its own cash line, and brings more customers', () => {
    const s = untilInvited();
    s.ops.cash = 50_000;
    const offer = invitation(s);
    const listed = endMonth(respond(s, offer.id, 'accept'));
    const not = endMonth(respond(s, offer.id, 'decline'));
    const core = listed.report.core;
    expect(core.marketplaceFees).toBeCloseTo(
      (core.revenueWeb - core.refunds) * MARKETPLACE_SHARE * MARKETPLACE_FEE,
      6,
    );
    expect(core.marketplaceFees).toBeGreaterThan(0);
    expect(not.report.core.marketplaceFees).toBe(0);
    expect(core.demandWeb).toBeGreaterThan(not.report.core.demandWeb * 1.05);
    const line = listed.state.cashbook.months
      .at(-1)
      ?.lines.find((l) => l.category === 'marketplace');
    // The month it signs, the line holds the setup cost and the first fees.
    expect(line?.amount).toBeCloseTo(-core.marketplaceFees - MARKETPLACE_SETUP, 6);
  });

  it('charges its setup cost on signing, under the marketplace line', () => {
    const s = untilInvited();
    s.ops.cash = 50_000;
    const listed = respond(s, invitation(s).id, 'accept');
    expect(listed.ops.cash).toBeCloseTo(s.ops.cash - MARKETPLACE_SETUP, 6);
    expect(listed.cashbook.open.marketplace).toBeCloseTo(-MARKETPLACE_SETUP, 6);
  });

  it('does not take a shop that cannot pay the setup cost', () => {
    const s = untilInvited();
    s.ops.cash = MARKETPLACE_SETUP - 1;
    const after = respond(s, invitation(s).id, 'accept');
    expect(after.ops.marketplaceShare).toBe(0);
    expect(after.ops.cash).toBe(MARKETPLACE_SETUP - 1);
  });

  it('is not offered again after a no, and changes nothing', () => {
    const s = untilInvited('lumo');
    let after = respond(s, invitation(s).id, 'decline');
    expect(after.ops.marketplaceShare).toBe(0);
    while (after.status === 'playing') {
      const { state, report } = endMonth(careful(after));
      expect(report.events.some((e) => e.kind === 'marketplaceOffer')).toBe(false);
      after = state;
    }
  });

  it("puts the fee in the price panel's margin once listed", () => {
    const s = untilInvited('snug');
    s.ops.cash = 50_000;
    const before = unitEconomics(s);
    const after = unitEconomics(respond(s, invitation(s).id, 'accept'));
    const fee = (before.price - before.returns) * MARKETPLACE_SHARE * MARKETPLACE_FEE;
    expect(after.marketplace).toBeCloseTo(fee, 6);
    expect(after.margin).toBeCloseTo(before.margin - fee, 6);
  });

  it("weighs new shoppers' margin against the fees on the player's estimates, never the truth", () => {
    const s = untilInvited();
    const o = marketplaceOutlook(s);
    expect(o.net).toBeCloseTo(o.extraMargin - o.fees, 6);
    expect(o.paybackMonths).toBe(o.net > 0 ? MARKETPLACE_SETUP / o.net : Infinity);
    expect(o.fees).toBeCloseTo(o.webUnits * MARKETPLACE_SHARE * o.feePerSale, 6);
    expect(o.extraMarginLow).toBeLessThan(o.extraMargin);
    expect(o.extraMarginHigh).toBeGreaterThan(o.extraMargin);
    const truthMoved = structuredClone(s);
    truthMoved.world.market *= 3;
    truthMoved.world.wtp *= 2;
    expect(marketplaceOutlook(truthMoved)).toEqual(o);
  });
});
