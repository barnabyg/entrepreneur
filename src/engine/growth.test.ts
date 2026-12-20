import { describe, expect, it } from 'vitest';
import { autoReorderBlock, autoReorderBuffer, salesRate, setAutoReorder } from './autoReorder';
import { careful, carefulOnAutopilot } from './bots';
import { PRODUCTS } from './products';
import { OVERHEAD_SELLING } from './economics';
import { blockingEvents, endMonth, newGame, orderQuote, respond } from './game';
import { recentSalesSinceLaunch } from './growth';
import { leadTime } from './manufacturing';
import { HELPER_MONTHLY_COST } from './helper';
import { CASH_WARNING, canSkip, skipAhead } from './skipAhead';
import type { EventKind, GameEvent, GameState } from './state';
import { unitEconomics } from './unitEconomics';
import { UPGRADE_COST } from './upgrade';

/** Play the careful bot until an event of `kind` waits for an answer. */
function untilOffered(kind: EventKind, productId = 'sprig', seeds = 20): GameState {
  for (let seed = 1; seed <= seeds; seed++) {
    let s = newGame(productId, seed);
    while (s.status === 'playing') {
      s = endMonth(careful(s)).state;
      if (s.inbox.some((e) => e.kind === kind)) return s;
    }
  }
  throw new Error(`No ${kind} in ${seeds} seeds`);
}

function eventOf(s: GameState, kind: EventKind) {
  const e = s.inbox.find((x) => x.kind === kind);
  if (!e) throw new Error(`No ${kind} waiting`);
  return e;
}

/** Answer whatever else is waiting, then end months with no other player action. */
function endMonths(input: GameState, n: number): GameState {
  let s = input;
  for (let i = 0; i < n && s.status === 'playing'; i++) {
    for (const e of blockingEvents(s)) s = respond(s, e.id, 'decline');
    s = endMonth(s).state;
  }
  return s;
}

/** A launched shop well stocked and with money in the bank: a quiet month. */
function quietShop(): GameState {
  let s = newGame('sprig', 24);
  while (s.status === 'playing' && s.ops.month < 18) s = endMonth(careful(s)).state;
  if (s.status !== 'playing' || s.stats.launchMonth === null) throw new Error('no quiet shop');
  s = careful(s);
  s.ops.cash = 80_000;
  s.ops.stock = 20_000;
  return s;
}

describe('product upgrade', () => {
  it('is offered at most once a run, after launch, with its cost and a range for the gain', () => {
    let offered = 0;
    for (let seed = 1; seed <= 10; seed++) {
      let s = newGame('lumo', seed);
      let count = 0;
      while (s.status === 'playing') {
        const { state, report } = endMonth(careful(s));
        for (const e of report.events.filter((x) => x.kind === 'upgradeOffer')) {
          count++;
          expect(state.stats.launchMonth).not.toBeNull();
          expect(e.month).toBeGreaterThan(state.stats.launchMonth ?? Infinity);
          expect(e.data.cost).toBe(UPGRADE_COST);
          expect(e.data.upliftLow).toBeLessThan(e.data.upliftMid ?? 0);
          expect(e.data.upliftMid).toBeLessThan(e.data.upliftHigh ?? 0);
        }
        s = state;
      }
      expect(count).toBeLessThanOrEqual(1);
      offered += count;
    }
    expect(offered).toBeGreaterThan(5);
  });

  it('costs money now and raises what customers will pay once it is ready', () => {
    // Money in the bank, so the shop lives long enough for the upgrade to finish.
    const s = structuredClone(untilOffered('upgradeOffer'));
    s.ops.cash = Math.max(s.ops.cash, 50_000);
    const offer = eventOf(s, 'upgradeOffer');
    const accepted = respond(s, offer.id, 'accept');
    expect(accepted.ops.cash).toBe(s.ops.cash - UPGRADE_COST);
    const later = endMonths(accepted, 4);
    expect(later.world.wtp).toBeGreaterThan(s.world.wtp);
    // Early buyers tell the player roughly what the new version is worth.
    // (Later sales data may refine it again, so check the reading itself.)
    expect(later.growth.upgrade.status).toBe('done');
    expect(later.growth.upgrade.estimate?.source).toBe('Upgrade buyers');
    expect(later.world.unitCost).toBeGreaterThan(s.world.unitCost);
    expect(later.feed.some((f) => f.text.includes('upgrade'))).toBe(true);

    const declined = endMonths(respond(s, offer.id, 'decline'), 4);
    expect(declined.world.wtp).toBe(s.world.wtp);
  });

  it('cannot be paid for without the cash', () => {
    const s = untilOffered('upgradeOffer');
    s.ops.cash = UPGRADE_COST - 1;
    const after = respond(s, eventOf(s, 'upgradeOffer').id, 'accept');
    expect(after.ops.cash).toBe(UPGRADE_COST - 1);
    expect(endMonths(after, 4).world.wtp).toBe(s.world.wtp);
  });
});

/** Accept the upgrade in every seed that offers it, and collect the pop-up when it is on sale. */
function upgradeReveals(seeds: number) {
  const out: { event: GameEvent; truth: number; wtpBefore: number; wtpAfter: number }[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    let s = newGame('lumo', seed);
    let wtpBefore = 0;
    while (s.status === 'playing') {
      const offer = s.inbox.find((e) => e.kind === 'upgradeOffer');
      if (offer) s = respond(s, offer.id, 'accept');
      if (s.growth.upgrade.status === 'building') wtpBefore = s.knowledge.wtp.median;
      const { state, report } = endMonth(careful(s));
      s = state;
      const event = report.events.find((e) => e.kind === 'upgradeReady');
      if (event) {
        const truth = s.growth.upgrade.uplift ?? NaN;
        out.push({ event, truth, wtpBefore, wtpAfter: s.knowledge.wtp.median });
        break;
      }
    }
  }
  return out;
}

describe('upgrade reveal', () => {
  it('shows a noisy estimate of the uplift, not the hidden truth, and agrees with the new price estimate', () => {
    const reveals = upgradeReveals(40);
    expect(reveals.length).toBeGreaterThan(10);
    let inside = 0;
    for (const { event, truth, wtpBefore, wtpAfter } of reveals) {
      const d = event.data;
      expect(d.uplift).toBeUndefined();
      const mid = d.upliftEstimate ?? NaN;
      // Both sit at the floor when the upgrade added nothing and the reading came in low.
      if (truth > 0) expect(mid).not.toBe(truth);
      expect(d.upliftEstimateLow).toBeLessThanOrEqual(mid);
      expect(d.upliftEstimateLow).toBeGreaterThanOrEqual(0);
      expect(d.upliftEstimateHigh).toBeGreaterThan(mid);
      if (truth >= (d.upliftEstimateLow ?? 0) && truth <= (d.upliftEstimateHigh ?? 0)) inside++;
      // The price estimate moves by the same reading.
      expect(wtpAfter).toBeCloseTo(wtpBefore * (1 + mid), 6);
      expect(event.tone === 'good').toBe(mid >= (d.upliftMid ?? 0));
    }
    // An honest 90% range holds the truth most of the time.
    expect(inside / reveals.length).toBeGreaterThan(0.7);
  });
});

describe('hiring a helper', () => {
  it('adds a monthly wage to running costs and brings in more customers', () => {
    const s = untilOffered('helperOffer');
    const offer = eventOf(s, 'helperOffer');
    expect(offer.data.monthlyCost).toBe(HELPER_MONTHLY_COST);
    const hired = endMonth(respond(s, offer.id, 'accept')).report.core;
    const not = endMonth(respond(s, offer.id, 'decline')).report.core;
    expect(hired.overhead).toBe(not.overhead);
    expect(hired.wages - not.wages).toBe(HELPER_MONTHLY_COST);
    expect(hired.demandWeb).toBeGreaterThan(not.demandWeb * 1.05);
  });

  it('quotes the same margin per unit as the price panel', () => {
    for (const productId of ['sprig', 'lumo', 'snug']) {
      const s = untilOffered('helperOffer', productId);
      const offer = eventOf(s, 'helperOffer');
      expect(offer.data.margin).toBeCloseTo(unitEconomics(s).margin, 6);
    }
  });

  it('says he is for good, and only comes to a shop with stock that sold in each of the last two months', () => {
    let offers = 0;
    for (const p of PRODUCTS) {
      for (let seed = 1; seed <= 20; seed++) {
        let s = newGame(p.id, seed);
        while (s.status === 'playing') {
          const { state, report } = endMonth(careful(s));
          s = state;
          const offer = report.events.find((e) => e.kind === 'helperOffer');
          if (!offer) continue;
          offers++;
          expect(offer.body).toMatch(/cannot let him go/);
          expect(s.ops.stock, `${p.id} ${String(seed)}`).toBeGreaterThan(0);
          for (const h of s.history.slice(-2)) expect(h.unitsSold).toBeGreaterThan(0);
        }
      }
    }
    expect(offers).toBeGreaterThan(20);
  });

  it('is offered at most once a run', () => {
    for (let seed = 1; seed <= 6; seed++) {
      let s = newGame('snug', seed);
      let count = 0;
      while (s.status === 'playing') {
        const { state, report } = endMonth(careful(s));
        count += report.events.filter((e) => e.kind === 'helperOffer').length;
        s = state;
      }
      expect(count).toBeLessThanOrEqual(1);
    }
  });
});

describe('auto-reorder', () => {
  it('reorders the same size when cover falls below the threshold', () => {
    let s = quietShop();
    s.ops.stock = 10;
    s.ops.orders = [];
    s = setAutoReorder(s, { qty: 2_500, belowMonths: 3 });
    const next = endMonth(s).state;
    expect(next.ops.orders.map((o) => o.qty)).toEqual([2_500]);
    // Plenty on order now: no second order next month.
    expect(endMonth(next).state.ops.orders.length).toBe(1);
  });

  it('does nothing while cover is above the threshold, or when cash cannot pay for the batch', () => {
    const stocked = setAutoReorder(quietShop(), { qty: 2_500, belowMonths: 3 });
    expect(endMonth(stocked).state.ops.orders).toEqual(stocked.ops.orders);

    let broke = quietShop();
    broke.ops.stock = 10;
    broke.ops.orders = [];
    broke.ops.cash = 12_000;
    broke = setAutoReorder(broke, { qty: 2_500, belowMonths: 3 });
    expect(endMonth(broke).state.ops.orders).toEqual([]);
  });

  it('keeps back VAT owed and bills due before the batch lands', () => {
    const shop = (): GameState => {
      let s = quietShop();
      s.ops.stock = 10;
      s.ops.orders = [];
      s = setAutoReorder(s, { qty: 2_500, belowMonths: 3 });
      // The batch, the running costs auto-reorder keeps back and £3,500 to spare.
      s.ops.cash = orderQuote(s, 2_500).total + autoReorderBuffer(s) + 3_500;
      return s;
    };
    expect(autoReorderBlock(shop())).toBeNull();
    // The same cash, but £5,000 of it is VAT collected for the tax office.
    const vat = shop();
    vat.ops.vatCollected = 5_000;
    expect(autoReorderBlock(vat)).toMatch(/VAT|bills/);
    expect(endMonth(vat).state.ops.orders).toEqual([]);
  });

  it('never leaves the cash short of a tax or VAT bill', () => {
    let reordered = 0;
    let taxFailures = 0;
    let runs = 0;
    for (const p of PRODUCTS) {
      for (let seed = 1; seed <= 20; seed++) {
        let s = newGame(p.id, seed);
        while (s.status === 'playing') s = endMonth(carefulOnAutopilot(s)).state;
        // A loss-making shop can still run out of cash for a bill. If it does, auto-reorder
        // must already have been holding back for it, not spending the money at the end.
        const failed = s.tax.failed;
        if (failed) {
          const lastOrder = Math.max(
            0,
            ...s.feed.filter((f) => f.text.startsWith('Auto-reorder placed')).map((f) => f.month),
          );
          const heldBack = s.feed.some(
            (f) =>
              f.text.startsWith('Auto-reorder could not order') &&
              f.month > lastOrder &&
              f.month <= failed.dueMonth,
          );
          expect(heldBack, `${p.id} seed ${String(seed)}`).toBe(true);
          taxFailures++;
        }
        runs++;
        if (s.stats.unitsOrdered > (s.stats.firstOrder?.qty ?? Infinity)) reordered++;
      }
    }
    // The standing order really did the restocking in most runs, and bills are rarely missed.
    expect(reordered).toBeGreaterThan(runs / 2);
    expect(taxFailures).toBeLessThanOrEqual(runs / 20);
  });

  it('is off by default', () => {
    const s = quietShop();
    s.ops.stock = 10;
    s.ops.orders = [];
    expect(endMonth(s).state.ops.orders).toEqual([]);
  });
});

describe('skip to the next decision', () => {
  it('is not available before launch or while a decision waits', () => {
    expect(canSkip(newGame('sprig', 1))).not.toBeNull();
    const offered = untilOffered('upgradeOffer');
    expect(canSkip(offered)).not.toBeNull();
    expect(canSkip(quietShop())).toBeNull();
  });

  it('ends quiet months until something needs the player, and says why it stopped', () => {
    const start = quietShop();
    const { state, reports, reason } = skipAhead(start);
    expect(reports.length).toBeGreaterThan(0);
    expect(state.ops.month).toBe(start.ops.month + reports.length);
    expect(reason.length).toBeGreaterThan(0);
    // It stopped because the player is needed, or because skipping on would be unsafe.
    const needed = blockingEvents(state).length > 0 || canSkip(state) !== null;
    expect(needed).toBe(true);
    // Every month before the last was quiet: nothing to answer.
    for (const r of reports.slice(0, -1)) {
      expect(r.events.filter((e) => e.tier === 'modal')).toEqual([]);
    }
  });

  it('stops while a reorder placed now could still arrive before the stock runs out', () => {
    const shop = (months: number): GameState => {
      const s = quietShop();
      s.ops.orders = [];
      s.ops.stock = Math.ceil(salesRate(s) * months);
      return s;
    };
    const lead = leadTime(quietShop());
    // Under lead time + 1 months of cover: the last month to reorder in time.
    expect(canSkip(shop(lead + 0.5))).toMatch(/reorder/i);
    expect(canSkip(shop(lead + 1.5))).toBeNull();
    // A standing order that will place the batch this month makes skipping safe again.
    const auto = setAutoReorder(shop(lead + 0.5), { qty: 2_500, belowMonths: lead + 1 });
    expect(canSkip(auto)).toBeNull();
  });

  it('stops after a demand burst the player may need stock or ads for', () => {
    const bursts = new Set<EventKind>(['viral', 'blogger']);
    let stopped = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let s = newGame('sprig', seed);
      while (s.status === 'playing' && s.ops.month < 14) s = endMonth(careful(s)).state;
      for (let i = 0; i < 6 && s.status === 'playing'; i++) {
        s = careful(s);
        if (canSkip(s)) break;
        const { state, reports, reason } = skipAhead(s);
        for (const r of reports.slice(0, -1)) {
          expect(r.events.some((e) => bursts.has(e.kind))).toBe(false);
        }
        const last = reports.at(-1)?.events ?? [];
        const burst = last.find((e) => bursts.has(e.kind));
        const louder = last.some((e) => e.tier === 'modal' || e.tone === 'bad');
        if (burst && !louder) {
          stopped++;
          expect(reason).toBe(burst.title);
        }
        s = state;
      }
    }
    expect(stopped).toBeGreaterThan(0);
  });

  it('stops at once when cash runs low', () => {
    const s = quietShop();
    s.ops.cash = 9_000;
    s.ops.adBudget = 0;
    expect(canSkip(s)).toMatch(/cash/i);
    // Just above the line, and a month that loses money: one month played, then it stops.
    const low = quietShop();
    low.ops.cash = CASH_WARNING + OVERHEAD_SELLING / 2;
    low.ops.price = 1;
    low.ops.adBudget = 0;
    // No stock balance, loan payment or flood of £1 parcels to tip it straight below zero.
    low.ops.orders = [];
    low.ops.loans = [];
    low.ops.shippingPerUnit = 0;
    low.ops.storagePerUnit = 0;
    low.offersMade.push('upgradeOffer', 'helperOffer', 'marketplaceOffer');
    const { reports, reason } = skipAhead(low);
    expect(reports.length).toBe(1);
    expect(reason).toMatch(/cash/i);
  });
});

describe('recentSalesSinceLaunch', () => {
  const point = (month: number, unitsWeb: number, stock = 100, unitsRetail = 0) => ({
    month,
    unitsWeb,
    unitsRetail,
    stock,
  });

  it('is null before launch', () => {
    expect(recentSalesSinceLaunch({ history: [point(1, 0)], stats: { launchMonth: null } })).toBe(
      null,
    );
  });

  it('averages the last three months since launch, ignoring months before it', () => {
    const history = [point(3, 0), point(4, 0), point(5, 300), point(6, 600)];
    expect(recentSalesSinceLaunch({ history, stats: { launchMonth: 5 } })).toEqual({
      web: 450,
      retail: 0,
      months: 2,
      soldOut: false,
    });
    history.push(point(7, 900, 0), point(8, 300));
    expect(recentSalesSinceLaunch({ history, stats: { launchMonth: 5 } })).toEqual({
      web: 600,
      retail: 0,
      months: 3,
      soldOut: true,
    });
  });

  it('keeps online and shop sales apart', () => {
    const history = [point(5, 400, 100, 100), point(6, 200, 100, 300)];
    expect(recentSalesSinceLaunch({ history, stats: { launchMonth: 5 } })).toEqual({
      web: 300,
      retail: 200,
      months: 2,
      soldOut: false,
    });
  });
});

describe('month history', () => {
  it('records online and shop sales apart, adding up to the units sold', () => {
    const s = quietShop();
    s.ops.retailActive = true;
    const { state, report } = endMonth(s);
    const last = state.history.at(-1);
    expect(last?.unitsWeb).toBe(report.core.unitsWeb);
    expect(last?.unitsRetail).toBe(report.core.unitsRetail);
    expect(report.core.unitsRetail).toBeGreaterThan(0);
    expect((last?.unitsWeb ?? 0) + (last?.unitsRetail ?? 0)).toBe(last?.unitsSold);
  });
});
