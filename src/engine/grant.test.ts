import { describe, expect, it } from 'vitest';
import { approvalChance, buildBusinessCase, GRANT_APPETITE } from './businessCase';
import { chooseMaterial } from './design';
import { askFamily } from './funding';
import { buildPrototype, buyResearch, endMonth, newGame } from './game';
import { pendingApplications } from './applications';
import { applyGrant, canApplyGrant, GRANT_AMOUNT, GRANT_MONTHS } from './grant';
import { stagesDone } from './roadmap';
import type { GameState } from './state';

function advance(s: GameState, months: number): GameState {
  let state = s;
  for (let i = 0; i < months; i++) state = endMonth(state).state;
  return state;
}

/** A glass design, desk research and a survey in month 1; on the day job, results by month 3. */
function researched(seed: number): GameState {
  const s = chooseMaterial(newGame('sprig', seed), 'glass');
  return advance(buyResearch(buyResearch(s, 'desk'), 'survey'), 2);
}

const grantChance = (s: GameState) => approvalChance(buildBusinessCase(s), GRANT_APPETITE);

describe('business case', () => {
  it('scores a plan built on gut feeling below one built on research', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(grantChance(newGame('sprig', seed))).toBeLessThan(grantChance(researched(seed)));
    }
  });

  it('treats an untested design estimate as a guess', () => {
    const c = buildBusinessCase(chooseMaterial(newGame('sprig', 1), 'glass'));
    expect(c.assumptions.find((a) => a.fact === 'unitCost')?.weak).toBe(true);
  });

  it('flags gut-feeling assumptions as weak and clears them once researched', () => {
    const guessed = buildBusinessCase(newGame('sprig', 1));
    expect(guessed.assumptions.filter((a) => a.weak).map((a) => a.fact)).toEqual(
      expect.arrayContaining(['wtp', 'market', 'cac', 'unitCost']),
    );
    const better = buildBusinessCase(researched(1));
    const weak = better.assumptions.filter((a) => a.weak).map((a) => a.fact);
    expect(weak).not.toContain('wtp');
    expect(weak).not.toContain('market');
    expect(weak).toContain('cac');
  });

  it('projects sales, margin and cash need from the estimates', () => {
    const c = buildBusinessCase(newGame('sprig', 1));
    expect(c.unitsPerMonth).toBeGreaterThan(0);
    expect(c.revenueYear).toBeGreaterThan(0);
    expect(c.unitMargin).toBeLessThan(c.price);
    expect(c.cashNeed).toBeGreaterThan(0);
  });

  it('judges the estimates, never the hidden truth', () => {
    const s = newGame('sprig', 1);
    const other: GameState = { ...s, world: { ...s.world, wtp: s.world.wtp * 3, market: 1 } };
    expect(buildBusinessCase(other)).toEqual(buildBusinessCase(s));
  });

  it('gets close to the appetite ceiling with everything researched', () => {
    let s = buildPrototype(askFamily(researched(3)));
    s = advance(s, 4);
    expect(s.prototype.status).toBe('done');
    s = advance(buyResearch(s, 'testAds'), 2);
    expect(grantChance(s)).toBeGreaterThan(0.6);
    expect(grantChance(s)).toBeLessThanOrEqual(GRANT_APPETITE.ceiling);
    expect(grantChance(newGame('sprig', 3))).toBeLessThan(0.15);
  });
});

/** A run that applies for the grant in month 2, after desk research and a survey. */
function applied(seed: number): GameState {
  return applyGrant(researched(seed));
}

/** Seeds whose grant decision (three months after applying) went each way. */
function decided(outcome: 'approved' | 'rejected'): { before: GameState; after: GameState } {
  for (let seed = 1; seed <= 60; seed++) {
    const before = applied(seed);
    const after = advance(before, GRANT_MONTHS);
    if (after.funding.applications[0]?.status === outcome) return { before, after };
  }
  throw new Error(`no ${outcome} grant in 60 seeds`);
}

describe('innovation grant', () => {
  it('is pending for three months and shown as pending meanwhile', () => {
    let s = applied(4);
    expect(pendingApplications(s)).toHaveLength(1);
    expect(pendingApplications(s)[0]?.kind).toBe('grant');
    s = advance(s, GRANT_MONTHS - 1);
    expect(pendingApplications(s)).toHaveLength(1);
    s = advance(s, 1);
    expect(pendingApplications(s)).toHaveLength(0);
    expect(s.funding.applications[0]?.status).not.toBe('pending');
  });

  it('records the approval chance of the case it was judged on', () => {
    const s = researched(4);
    expect(applyGrant(s).funding.applications[0]?.chance).toBeCloseTo(grantChance(s));
  });

  it('cannot be applied for twice at once', () => {
    const s = applied(4);
    expect(canApplyGrant(s)).not.toBeNull();
    expect(applyGrant(s)).toBe(s);
  });

  it('pays €25,000 with no equity on approval, revealed as a full pop-up', () => {
    const { before, after } = decided('approved');
    const report = endMonth(advance(before, GRANT_MONTHS - 1)).report;
    const reveal = report.events.find((e) => e.kind === 'grantApproved');
    expect(reveal?.tier).toBe('modal');
    expect(reveal?.character).toBe('grant');
    expect(after.inbox.map((e) => e.kind)).toContain('grantApproved');
    expect(report.endCash - report.startCash).toBeCloseTo(report.core.cashFlow + GRANT_AMOUNT);
    expect(GRANT_AMOUNT).toBe(25_000);
    expect(after.ownership).toBe(before.ownership);
    expect(canApplyGrant(after)).not.toBeNull();
  });

  it('explains a rejection in plain words and allows reapplying', () => {
    const { after } = decided('rejected');
    const letter = after.inbox.find((e) => e.kind === 'grantRejected');
    expect(letter?.tier).toBe('modal');
    // Applied without test ads or a prototype: the letter names those gaps.
    expect(letter?.body).toMatch(/cost(s)? to win a customer/);
    expect(after.funding.applications[0]?.concerns.length).toBeGreaterThan(0);
    expect(canApplyGrant(after)).toBeNull();
    expect(pendingApplications(applyGrant(after))).toHaveLength(1);
  });

  it('is decided by the case, not by luck alone: better cases win more often', () => {
    let guessed = 0;
    let solid = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const g = advance(applyGrant(newGame('sprig', seed)), GRANT_MONTHS);
      const r = advance(applied(seed), GRANT_MONTHS);
      if (g.funding.applications[0]?.status === 'approved') guessed++;
      if (r.funding.applications[0]?.status === 'approved') solid++;
    }
    expect(solid).toBeGreaterThan(guessed);
  });

  it('is deterministic per seed', () => {
    const a = advance(applied(9), GRANT_MONTHS);
    const b = advance(applied(9), GRANT_MONTHS);
    expect(a.funding.applications).toEqual(b.funding.applications);
  });

  it('completes the Funding stage once the money arrives', () => {
    const { before, after } = decided('approved');
    expect(stagesDone(before).funding).toBe(false);
    expect(stagesDone(after).funding).toBe(true);
  });
});
