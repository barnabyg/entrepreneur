import { describe, expect, it } from 'vitest';
import { askFamily, quitDayJob } from './funding';
import {
  canChangeMaterial,
  canChooseMaterial,
  chooseMaterial,
  MATERIAL_CHANGE_COST,
  materialOutlook,
} from './design';
import {
  buildPrototype,
  buyResearch,
  canBuildPrototype,
  endMonth,
  newGame,
  PROTOTYPE_COST,
} from './game';
import { approvalChance, buildBusinessCase, GRANT_APPETITE } from './businessCase';
import { confidence } from './knowledge';
import { PRODUCTS, productById } from './products';
import { currentStage, stagesDone } from './roadmap';
import type { GameState } from './state';

function advance(s: GameState, n: number): GameState {
  let state = s;
  for (let i = 0; i < n; i++) state = endMonth(state).state;
  return state;
}

function prototyped(productId: string, seed: number, material: string): GameState {
  let s = chooseMaterial(askFamily(quitDayJob(newGame(productId, seed))), material);
  s = buildPrototype(s);
  return advance(s, 2);
}

describe('design: materials', () => {
  it('every product offers several materials', () => {
    for (const p of PRODUCTS) {
      expect(p.materials.length).toBeGreaterThanOrEqual(3);
      expect(new Set(p.materials.map((m) => m.id)).size).toBe(p.materials.length);
    }
  });

  it('starts with no material and a design stage before the prototype', () => {
    const s = newGame('sprig', 7);
    expect(s.design.material).toBeNull();
    expect(stagesDone(s).design).toBe(false);
    expect(currentStage(chooseMaterial(s, 'glass'))).not.toBe('design');
    expect(stagesDone(chooseMaterial(s, 'glass')).design).toBe(true);
  });

  it('needs a material before building a prototype', () => {
    const s = newGame('sprig', 7);
    expect(canBuildPrototype(s)).toMatch(/material/i);
    expect(buildPrototype(s)).toBe(s);
    expect(canBuildPrototype(chooseMaterial(s, 'ceramic'))).toBeNull();
  });

  it('shifts the hidden facts: same seed and same choice give the same truth', () => {
    const a = chooseMaterial(newGame('sprig', 42), 'glass');
    const b = chooseMaterial(newGame('sprig', 42), 'glass');
    const c = chooseMaterial(newGame('sprig', 42), 'recycledPlastic');
    expect(a.world).toEqual(b.world);
    expect(a.ops.shippingPerUnit).toBe(b.ops.shippingPerUnit);
    expect(a.world.unitCost).not.toBe(c.world.unitCost);
    expect(a.world.wtp).not.toBe(c.world.wtp);
    // Market and ad costs do not depend on the material.
    expect(a.world.market).toBe(c.world.market);
    expect(a.world.cac).toBe(c.world.cac);
  });

  it("a material's truth does not depend on what was picked first", () => {
    const direct = chooseMaterial(newGame('lumo', 5), 'aluminium');
    const detour = chooseMaterial(chooseMaterial(newGame('lumo', 5), 'abs'), 'aluminium');
    expect(detour.world.unitCost).toBeCloseTo(direct.world.unitCost, 9);
    expect(detour.world.wtp).toBeCloseTo(direct.world.wtp, 9);
    expect(detour.ops.shippingPerUnit).toBeCloseTo(direct.ops.shippingPerUnit, 9);
  });

  it('cheap materials are cheaper on average across seeds', () => {
    let glass = 0;
    let plastic = 0;
    for (let seed = 1; seed <= 40; seed++) {
      glass += chooseMaterial(newGame('sprig', seed), 'glass').world.unitCost;
      plastic += chooseMaterial(newGame('sprig', seed), 'recycledPlastic').world.unitCost;
    }
    expect(plastic).toBeLessThan(glass);
  });

  it('choosing a material moves the estimates by the expected effect, honestly widened', () => {
    const s = newGame('sprig', 3);
    const outlook = materialOutlook(s, 'ceramic');
    const after = chooseMaterial(s, 'ceramic');
    expect(after.knowledge.unitCost.median).toBeCloseTo(outlook.unitCost.median, 9);
    expect(after.knowledge.unitCost.sigma).toBeGreaterThan(s.knowledge.unitCost.sigma);
    expect(after.knowledge.wtp.median).toBeGreaterThan(s.knowledge.wtp.median);
    expect(after.ops.shippingPerUnit).toBeGreaterThan(productById('sprig').shippingPerUnit);
  });

  it('the prototype refines the estimates for the chosen material', () => {
    const s = prototyped('sprig', 11, 'glass');
    expect(s.prototype.status).toBe('done');
    expect(s.knowledge.unitCost.sigma).toBeLessThanOrEqual(0.05);
    const err = Math.abs(Math.log(s.knowledge.unitCost.median / s.world.unitCost));
    expect(err).toBeLessThan(0.2);
  });

  it("the chosen material's card shows what the prototype taught, not the old guess", () => {
    const s = prototyped('sprig', 11, 'glass');
    expect(materialOutlook(s, 'glass').unitCost).toEqual(s.knowledge.unitCost);
    expect(materialOutlook(s, 'ceramic').unitCost.sigma).toBeGreaterThan(0.2);
  });

  it('choosing is free before the prototype and locked while it is built', () => {
    let s = chooseMaterial(newGame('snug', 9), 'gel');
    expect(s.ops.cash).toBe(newGame('snug', 9).ops.cash);
    s = buildPrototype(s);
    expect(canChooseMaterial(s, 'bamboo')).not.toBeNull();
    expect(chooseMaterial(s, 'bamboo')).toBe(s);
  });

  it('changing material after a prototype costs time and money and re-runs the prototype', () => {
    const s = prototyped('sprig', 21, 'glass');
    expect(canChangeMaterial(s, 'glass')).not.toBeNull();
    expect(canChangeMaterial(s, 'ceramic')).toBeNull();
    const changed = chooseMaterial(s, 'ceramic');
    expect(changed.ops.cash).toBe(s.ops.cash - MATERIAL_CHANGE_COST);
    expect(changed.ledger.prototype).toBe(MATERIAL_CHANGE_COST);
    expect(changed.design.material).toBe('ceramic');
    expect(changed.design.changes).toBe(1);
    expect(changed.prototype.status).toBe('building');
    expect(MATERIAL_CHANGE_COST).toBeLessThan(PROTOTYPE_COST);
    // The old prototype's narrow unit-cost estimate does not carry over.
    expect(changed.knowledge.unitCost.sigma).toBeGreaterThan(0.1);
    const done = advance(changed, 2);
    expect(done.prototype.status).toBe('done');
    expect(done.knowledge.unitCost.sigma).toBeLessThanOrEqual(0.05);
  });

  it('keeps event edits to the truth when changing material', () => {
    const s = prototyped('sprig', 21, 'glass');
    s.world.unitCost *= 1.1; // e.g. the factory raised prices
    const there = chooseMaterial(s, 'ceramic');
    const back = advance(there, 2);
    const again = chooseMaterial(back, 'glass');
    expect(again.world.unitCost).toBeCloseTo(s.world.unitCost, 9);
  });

  it('cannot change material once a factory order is placed', () => {
    const s = prototyped('sprig', 21, 'glass');
    s.stats.unitsOrdered = 500;
    expect(canChangeMaterial(s, 'ceramic')).toMatch(/order/i);
  });
});

describe('choosing a material after a survey', () => {
  it('keeps what the survey taught about willingness to pay', () => {
    let s = buyResearch(newGame('sprig', 7), 'survey');
    s = advance(s, 1);
    expect(s.knowledge.wtp.source).toBe('Customer survey');
    const before = approvalChance(buildBusinessCase(s), GRANT_APPETITE);
    const after = chooseMaterial(s, 'glass');
    expect(after.knowledge.wtp.source).toBe('Customer survey');
    expect(confidence(after.knowledge.wtp)).toBe('solid');
    // Only the material's own uncertainty is added on top of the survey.
    expect(after.knowledge.wtp.sigma).toBeLessThan(0.11);
    expect(approvalChance(buildBusinessCase(after), GRANT_APPETITE)).toBeGreaterThan(before * 0.95);
  });
});
