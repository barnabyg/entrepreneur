import { describe, expect, it } from 'vitest';
import { chooseMaterial } from './design';
import { unitCostFor } from './economics';
import { drawEvent } from './events';
import { quitDayJob } from './funding';
import {
  blockingEvents,
  buildPrototype,
  canOrder,
  endMonth,
  newGame,
  orderQuote,
  placeOrder,
  respond,
} from './game';
import {
  canChooseMethod,
  canCommissionTooling,
  canRefinePrototype,
  chooseMethod,
  commissionTooling,
  costCurve,
  customsExposedOrders,
  customsOutlook,
  leadTimeOutlook,
  methodLogistics,
  methodOutlook,
  orderSizes,
  refinePrototype,
  REFINE_COST,
} from './manufacturing';
import { productById } from './products';
import { stream } from './rng';
import { currentStage, stagesDone } from './roadmap';
import type { GameState } from './state';

function advance(s: GameState, n: number): GameState {
  let state = s;
  for (let i = 0; i < n; i++) state = endMonth(state).state;
  return state;
}

function withCash(s: GameState, cash: number): GameState {
  return { ...s, ops: { ...s.ops, cash } };
}

/** Full time, plenty of cash, glass Sprig, prototype finished at the start of month 3. */
function prototyped(seed: number, method?: string): GameState {
  let s = withCash(chooseMaterial(quitDayJob(newGame('sprig', seed)), 'glass'), 100_000);
  if (method) s = chooseMethod(s, method);
  return advance(buildPrototype(s), 2);
}

describe('manufacturing methods', () => {
  it('every product offers small batch, injection moulding and an overseas factory', () => {
    for (const id of ['sprig', 'lumo', 'snug']) {
      const methods = productById(id).methods;
      expect(methods.map((m) => m.id)).toEqual(['smallBatch', 'injection', 'overseas']);
      const [small, mould, overseas] = methods;
      expect(small?.toolingCost).toBe(0);
      expect(mould?.toolingCost).toBeGreaterThanOrEqual(12_000);
      expect(overseas?.leadTime).toBe(3);
      expect(Math.min(...(small?.sizes ?? []))).toBeLessThan(500);
    }
  });

  it('needs a method before the first order, and a Manufacturing stage after Funding', () => {
    const s = prototyped(4);
    expect(canOrder(s, 500)).toMatch(/how it is made/i);
    expect(stagesDone(s).manufacturing).toBe(false);
    const small = chooseMethod(s, 'smallBatch');
    expect(stagesDone(small).manufacturing).toBe(true);
    expect(canOrder(small, 250)).toBeNull();
    expect(currentStage(small)).not.toBe('manufacturing');
  });

  it('needs a material before a method', () => {
    expect(canChooseMethod(newGame('sprig', 1), 'injection')).toMatch(/material/i);
  });

  it('shifts the hidden unit cost and defect rate, reproducibly per seed and choice', () => {
    const base = withCash(chooseMaterial(newGame('sprig', 42), 'glass'), 50_000);
    const a = chooseMethod(base, 'overseas');
    const b = chooseMethod(chooseMethod(base, 'smallBatch'), 'overseas');
    expect(a.world.unitCost).toBeCloseTo(b.world.unitCost, 9);
    expect(a.world.defect).toBeCloseTo(b.world.defect, 9);
    expect(chooseMethod(base, 'smallBatch').world.unitCost).toBeGreaterThan(a.world.unitCost);
    // Market and ad costs are not the factory's business.
    expect(a.world.market).toBe(base.world.market);
  });

  it('is cheaper per unit overseas, and dearest in small batches, across seeds', () => {
    const avg = { smallBatch: 0, injection: 0, overseas: 0 };
    for (let seed = 1; seed <= 30; seed++) {
      const s = chooseMaterial(newGame('sprig', seed), 'glass');
      for (const m of ['smallBatch', 'injection', 'overseas'] as const) {
        avg[m] += chooseMethod(s, m).world.unitCost;
      }
    }
    expect(avg.overseas).toBeLessThan(avg.injection);
    expect(avg.injection).toBeLessThan(avg.smallBatch);
  });

  it('moves the estimate by the expected effect before a prototype, and quotes after it', () => {
    const s = chooseMaterial(newGame('sprig', 3), 'glass');
    const outlook = methodOutlook(s, 'smallBatch');
    const small = chooseMethod(s, 'smallBatch');
    expect(small.knowledge.unitCost.median).toBeCloseTo(outlook.unitCost.median, 9);
    expect(small.knowledge.unitCost.median).toBeGreaterThan(s.knowledge.unitCost.median);
    const quoted = chooseMethod(prototyped(3), 'injection');
    expect(quoted.knowledge.unitCost.sigma).toBeLessThanOrEqual(0.05);
    expect(quoted.knowledge.unitCost.source).toMatch(/quote/i);
  });

  it('lets small batch make a test batch of a few hundred, quickly', () => {
    const s = chooseMethod(prototyped(5), 'smallBatch');
    expect(orderSizes(s)).toContain(100);
    expect(canOrder(s, 1000)).not.toBeNull();
    const ordered = placeOrder(s, 250);
    const lead = leadTimeOutlook(s, 'smallBatch');
    expect(lead.known).toBe(true);
    expect(lead.low).toBeLessThanOrEqual(2);
    expect(ordered.ops.orders[0]?.arrivesMonth).toBe(s.ops.month + lead.low);
  });

  it('charges the mould before the first moulded order, then fires the mould moment', () => {
    let s = chooseMethod(prototyped(6), 'injection');
    const mould = productById('sprig').methods[1]?.toolingCost ?? 0;
    expect(canOrder(s, 1000)).toMatch(/mould/i);
    const before = s.ops.cash;
    s = commissionTooling(s);
    expect(s.ops.cash).toBe(before - mould);
    expect(canOrder(s, 1000)).toMatch(/mould/i);
    expect(canCommissionTooling(s)).not.toBeNull();
    const { state, report } = endMonth(s);
    expect(state.design.tooling.status).toBe('building');
    expect(report.events.some((e) => e.kind === 'toolingReady')).toBe(false);
    const done = endMonth(state);
    const moment = done.report.events.find((e) => e.kind === 'toolingReady');
    expect(moment?.tier).toBe('modal');
    expect(moment?.choices).toEqual([]);
    expect(blockingEvents(done.state).some((e) => e.kind === 'toolingReady')).toBe(true);
    const acked = respond(done.state, moment?.id ?? -1, 'ok');
    expect(blockingEvents(acked).some((e) => e.kind === 'toolingReady')).toBe(false);
    expect(canOrder(acked, 1000)).toBeNull();
    const ordered = placeOrder(acked, 1000);
    expect(ordered.ops.orders[0]?.arrivesMonth).toBe(acked.ops.month + 2);
    // Only the deposit is charged: the mould is already paid.
    expect(ordered.ops.cash).toBeCloseTo(acked.ops.cash - orderQuote(acked, 1000).deposit, 6);
  });

  it('cuts a mould only for a finished prototype', () => {
    let s = withCash(
      chooseMethod(chooseMaterial(newGame('sprig', 2), 'glass'), 'injection'),
      50_000,
    );
    expect(canCommissionTooling(s)).toBe('Needs a finished prototype');
    expect(commissionTooling(s)).toBe(s);
    s = advance(buildPrototype(quitDayJob(s)), 2);
    expect(canCommissionTooling(s)).toBeNull();
  });

  it('needs a new mould after a design change', () => {
    let s = commissionTooling(chooseMethod(prototyped(8), 'injection'));
    expect(chooseMaterial(s, 'ceramic')).toBe(s); // locked while the mould is cut
    s = advance(s, 2);
    expect(canOrder(s, 1000)).toBeNull();
    const changed = advance(chooseMaterial(s, 'ceramic'), 2);
    expect(changed.prototype.status).toBe('done');
    expect(changed.design.tooling.status).toBe('none');
    expect(canOrder(changed, 1000)).toMatch(/mould/i);
    expect(canCommissionTooling(changed)).toBeNull();
    expect(commissionTooling(changed).design.toolingBought).toBe(2);
  });

  it('keeps the mould when switching method away and back', () => {
    const s = advance(commissionTooling(chooseMethod(prototyped(8), 'injection')), 2);
    const back = chooseMethod(chooseMethod(s, 'smallBatch'), 'injection');
    expect(canOrder(back, 1000)).toBeNull();
  });

  it('makes overseas orders slower and more prone to customs hold-ups', () => {
    let s = advance(commissionTooling(chooseMethod(prototyped(10), 'overseas')), 2);
    s = placeOrder(s, 2500);
    expect(s.ops.orders[0]?.arrivesMonth).toBeGreaterThanOrEqual(s.ops.month + 3);
    let overseas = 0;
    let mould = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const [method, size] of [
        ['overseas', 2500],
        ['injection', 2500],
      ] as const) {
        let g = chooseMethod(prototyped(seed), method);
        g = advance(withCash(commissionTooling(g), 100_000), 2);
        g = placeOrder(g, size);
        const due = g.ops.orders[0]?.arrivesMonth ?? 0;
        const after = advance(g, 1);
        const late = (after.ops.orders[0]?.arrivesMonth ?? due) > due;
        if (late && method === 'overseas') overseas++;
        if (late && method === 'injection') mould++;
      }
    }
    expect(overseas).toBeGreaterThan(mould);
  });

  it('never holds a small batch at customs: it is made at home', () => {
    let s = placeOrder(prototyped(5, 'smallBatch'), 500);
    expect(s.ops.orders[0]?.method).toBe('smallBatch');
    expect(customsExposedOrders(s)).toEqual([]);
    for (let i = 0; i < 300; i++) {
      const g = structuredClone(s);
      expect(drawEvent(g, stream(i, 'customs-test'))?.kind).not.toBe('customsDelay');
    }
    for (let seed = 1; seed <= 40; seed++) {
      let g = placeOrder(prototyped(seed, 'smallBatch'), 500);
      for (let m = 0; m < 3 && g.status === 'playing'; m++) {
        const { state, report } = endMonth(g);
        expect(report.events.map((e) => e.kind)).not.toContain('customsDelay');
        expect(report.events.map((e) => e.kind)).not.toContain('customsHold');
        g = state;
        g = placeOrder(g, 500);
      }
    }
    s = placeOrder(s, 500);
    expect(customsExposedOrders(s)).toEqual([]);
  });

  it('can still hold an overseas order, and holds only that one', () => {
    let s = advance(commissionTooling(prototyped(10, 'overseas')), 2);
    s = placeOrder(s, 2500);
    s.ops.orders.push({
      qty: 500,
      unitCost: 5,
      arrivesMonth: s.ops.month + 1,
      balanceDue: 0,
      method: 'smallBatch',
    });
    expect(customsExposedOrders(s)).toHaveLength(1);
    const kinds = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const g = structuredClone(s);
      const due = g.ops.orders.map((o) => o.arrivesMonth);
      const event = drawEvent(g, stream(i, 'customs-test'));
      if (event?.kind !== 'customsDelay') continue;
      kinds.add(event.kind);
      expect(g.ops.orders[0]?.arrivesMonth).toBe((due[0] ?? 0) + 1);
      expect(g.ops.orders[1]?.arrivesMonth).toBe(due[1]);
    }
    expect(kinds.has('customsDelay')).toBe(true);
  });

  it('hides lead time and customs risk as estimates until a quote or shipments reveal them', () => {
    const fresh = chooseMaterial(newGame('sprig', 3), 'glass');
    const guess = leadTimeOutlook(fresh, 'overseas');
    expect(guess).toEqual({ low: 3, high: 4, known: false });
    const customs = customsOutlook(fresh, 'overseas');
    expect(customs.sigma).toBeGreaterThan(0.3);
    // A quote, with a finished prototype, pins the lead time down.
    const quoted = chooseMethod(prototyped(3), 'overseas');
    const lead = leadTimeOutlook(quoted, 'overseas');
    expect(lead.known).toBe(true);
    expect(lead.low).toBe(lead.high);
    expect([3, 4]).toContain(lead.low);
    // Shipments teach you how often customs holds your stock.
    const seen = structuredClone(quoted);
    seen.design.shipments.overseas = 3;
    expect(customsOutlook(seen, 'overseas').sigma).toBeLessThan(customs.sigma);
  });

  it('lets lead times slip and customs risk vary from world to world', () => {
    const leads = new Set<number>();
    const risks = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const s = chooseMethod(prototyped(seed), 'overseas');
      leads.add(leadTimeOutlook(s, 'overseas').low);
      risks.add(Math.round(methodLogistics(s, 'overseas').customsRisk * 1000));
    }
    expect(leads).toEqual(new Set([3, 4]));
    expect(risks.size).toBeGreaterThan(10);
  });

  it('plots total cost against order size from estimates, tooling included until paid', () => {
    const s = prototyped(12);
    const injection = costCurve(s, 'injection');
    const mould = productById('sprig').methods[1]?.toolingCost ?? 0;
    const est = methodOutlook(s, 'injection').unitCost.median;
    expect(injection.filter((p) => p.allowed).map((p) => p.qty)).toEqual([1000, 2500, 5000, 10000]);
    const first = injection.find((p) => p.qty === 1000);
    expect(first?.mid).toBeCloseTo(mould + 1000 * unitCostFor(1000, est), 6);
    expect(first?.low ?? 0).toBeLessThan(first?.mid ?? 0);
    expect(first?.high ?? 0).toBeGreaterThan(first?.mid ?? 0);
    // Moves with the player's estimate, not the hidden truth.
    const truthChanged = { ...s, world: { ...s.world, unitCost: s.world.unitCost * 3 } };
    expect(costCurve(truthChanged, 'injection')).toEqual(injection);
    const paid = advance(commissionTooling(chooseMethod(s, 'injection')), 2);
    const after = costCurve(paid, 'injection').find((p) => p.qty === 1000);
    expect(after?.mid ?? 0).toBeLessThan(first?.mid ?? 0);
  });

  it('a second prototype round costs money and time and lowers the defect rate', () => {
    const s = chooseMethod(prototyped(14), 'injection');
    expect(canRefinePrototype(s)).toBeNull();
    const refining = refinePrototype(s);
    expect(refining.ops.cash).toBe(s.ops.cash - REFINE_COST);
    expect(refining.prototype.status).toBe('building');
    expect(refining.world.defect).toBeLessThan(s.world.defect);
    expect(canOrder(refining, 1000)).not.toBeNull();
    const done = advance(refining, 1);
    expect(done.prototype.status).toBe('done');
    expect(done.prototype.iterating).toBe(false);
    expect(done.knowledge.defect.median).toBeLessThan(s.knowledge.defect.median);
    expect(done.knowledge.defect.source).toBe('Second prototype');
    expect(canRefinePrototype(done)).toMatch(/already/i);
  });

  it('a second round is only possible before committing to tooling', () => {
    const s = commissionTooling(chooseMethod(prototyped(14), 'injection'));
    expect(canRefinePrototype(s)).toMatch(/tooling/i);
  });
});
