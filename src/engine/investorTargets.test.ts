import { describe, expect, it } from 'vitest';
import { careful } from './bots';
import { ANGEL_OFFER } from './angel';
import { ACKNOWLEDGE, raiseEvent } from './events';
import { blockingEvents, endMonth, newGame, respond, setAdBudget } from './game';
import {
  adFloor,
  ANGEL_AD_FLOOR,
  ANGEL_FLOOR_MONTHS,
  ANGEL_PENALTY_POINTS,
  ANGEL_TARGET_MULTIPLES,
  evaluateCheckpoints,
  investorLessons,
  ownershipNote,
  pendingCheckpoints,
  planCheckpoints,
  trailingRevenue,
} from './investorTargets';
import { stream } from './rng';
import { canSkip, skipAhead } from './skipAhead';
import type { GameState, HistoryPoint } from './state';

function point(month: number, revenue: number): HistoryPoint {
  return {
    month,
    cash: 0,
    revenue,
    operatingProfit: 0,
    recurringCashFlow: 0,
    unitsSold: 0,
    unitsWeb: 0,
    unitsRetail: 0,
    stock: 0,
    luck: null,
  };
}

/** Monthly revenue in the three months before Marta invests in the tests below. */
const BASE = 1_500;
/** Her first target on that revenue: twice it. */
const FIRST_TARGET = 3_000;

/** A run where Marta is ready to offer: launched, selling `BASE` a month for three months. */
function readyForMarta(month: number, launchMonth: number): GameState {
  const s = newGame('sprig', 3);
  s.ops.month = month;
  s.prototype.status = 'done';
  for (const f of ['wtp', 'market', 'cac'] as const) s.knowledge[f].sigma = 0.1;
  s.stats.launchMonth = launchMonth;
  s.history = [1, 2, 3].map((i) => point(month - i, BASE)).reverse();
  return s;
}

const offerOf = (s: GameState) => raiseEvent(s, ANGEL_OFFER, stream(1, 'angel'));

/** Marta's offer made and accepted in `month`; the history is cleared for the tests to fill. */
function withMarta(month: number, launchMonth = month - 3): GameState {
  const s = readyForMarta(month, launchMonth);
  const accepted = respond(s, offerOf(s).id, 'accept');
  accepted.history = [];
  return accepted;
}

describe('the 3-month revenue average', () => {
  it('averages the three months ending at the checkpoint', () => {
    const history = [point(9, 50_000), point(10, 3_000), point(11, 6_000), point(12, 0)];
    expect(trailingRevenue(history, 12)).toBe(3_000);
  });

  it('counts months with no record (before launch) as zero', () => {
    expect(trailingRevenue([point(12, 9_000)], 12)).toBe(3_000);
  });
});

describe('scheduling the checkpoints', () => {
  it('sets three rising targets 6, 12 and 18 months after the investment', () => {
    const plan = planCheckpoints(readyForMarta(8, 5));
    expect(plan.map((c) => c.month)).toEqual([14, 20, 26]);
    expect(ANGEL_TARGET_MULTIPLES).toEqual([2, 3, 4]);
    expect(plan.map((c) => c.target)).toEqual([3_000, 4_500, 6_000]);
  });

  it('sets the targets relative to the revenue when she invests', () => {
    const big = readyForMarta(8, 2);
    for (const h of big.history) h.revenue = 12_000;
    expect(planCheckpoints(big).map((c) => c.target)).toEqual([24_000, 36_000, 48_000]);
    // Rounded to £500, and never nothing at all.
    for (const h of big.history) h.revenue = 1_130;
    expect(planCheckpoints(big).map((c) => c.target)).toEqual([2_500, 3_500, 4_500]);
    for (const h of big.history) h.revenue = 0;
    expect(planCheckpoints(big).map((c) => c.target)).toEqual([500, 500, 500]);
  });

  it('drops checkpoints after month 36', () => {
    expect(planCheckpoints(readyForMarta(22, 10)).map((c) => c.month)).toEqual([28, 34]);
    expect(planCheckpoints(readyForMarta(31, 10))).toEqual([]);
  });
});

describe('accepting Marta', () => {
  it('lists the targets in the offer before the choice', () => {
    const s = readyForMarta(8, 5);
    const offer = offerOf(s);
    expect(offer.body).toMatch(/She wants £3,000 a month by month 14/);
    expect(offer.body).toContain('£6,000 by month 26');
    expect(offer.choices.find((c) => c.id === 'decline')?.detail).toMatch(
      /^You keep 100% of your company/,
    );
    const share = Math.round((offer.data.share ?? 0) * 100);
    expect(offer.choices.find((c) => c.id === 'accept')?.detail).toContain(
      `You would own ${100 - share}% of your company.`,
    );
  });

  it('creates the checkpoints in state', () => {
    const s = withMarta(8, 5);
    expect(s.investor?.checkpoints.map((c) => [c.month, c.status])).toEqual([
      [14, 'pending'],
      [20, 'pending'],
      [26, 'pending'],
    ]);
  });

  it('creates nothing when declined', () => {
    const s = readyForMarta(8, 5);
    expect(respond(s, offerOf(s).id, 'decline').investor).toBeNull();
  });

  it('shows each pending checkpoint with its progress', () => {
    const s = withMarta(8, 5);
    s.history.push(point(5, 1_000), point(6, 2_000), point(7, 3_000));
    const [first] = pendingCheckpoints(s);
    expect(first).toMatchObject({ month: 14, target: FIRST_TARGET, average: 2_000 });
    expect(pendingCheckpoints(s)).toHaveLength(3);
  });
});

describe('the tracker during a checkpoint window', () => {
  /** Marta in month 8 (checkpoint 14, target £3,000); sales slump in the checkpoint month, as
   * in the playtest that found the run rate and the verdict disagreeing. */
  function inCheckpointMonth(): GameState {
    const s = withMarta(8, 5);
    s.history.push(point(11, 4_000), point(12, 3_500), point(13, 3_000));
    s.ops.month = 14;
    return s;
  }

  it('in the checkpoint month, shows what the checkpoint will count, not the run rate', () => {
    const s = inCheckpointMonth();
    const [tracker] = pendingCheckpoints(s);
    // The run rate (months 11–13) clears the target, yet the checkpoint averages 12–14.
    expect(tracker?.average).toBe(3_500);
    expect(tracker).toMatchObject({ month: 14, counted: 6_500, monthsLeft: 1, needed: 2_500 });
    expect(tracker?.progress).toBe('months 12–14 count: £6,500 so far; this month needs £2,500');

    const slump = structuredClone(s);
    slump.ops.month = 15;
    evaluateCheckpoints(slump, 14, 1_500);
    const verdict = slump.investor?.checkpoints[0];
    expect(verdict?.average).toBeCloseTo(((tracker?.counted ?? 0) + 1_500) / 3);
    expect(verdict?.status).toBe('missed');
  });

  it("selling exactly what the tracker says is needed meets the target, a pound less doesn't", () => {
    for (const [extra, status] of [
      [0, 'met'],
      [-1, 'missed'],
    ] as const) {
      const s = inCheckpointMonth();
      const needed = pendingCheckpoints(s)[0]?.needed ?? 0;
      s.ops.month = 15;
      evaluateCheckpoints(s, 14, needed + extra);
      expect(s.investor?.checkpoints[0]?.status).toBe(status);
    }
  });

  it('labels the run rate before the window opens, and spreads the need once it has', () => {
    const s = withMarta(8, 5);
    s.history.push(point(9, 1_000), point(10, 2_000), point(11, 3_000));
    s.ops.month = 12;
    expect(pendingCheckpoints(s)[0]?.progress).toBe(
      'months 12–14 count; months 12–14 need £3,000 a month',
    );
    s.ops.month = 11;
    expect(pendingCheckpoints(s)[0]?.progress).toBe('last 3 months: £1,000 a month');
    s.history.push(point(12, 10_000));
    s.ops.month = 13;
    expect(pendingCheckpoints(s)[0]?.progress).toBe(
      'months 12–14 count: £10,000 so far, target reached',
    );
  });
});

describe('checkpoint results', () => {
  /** Marta in month 8; the checkpoint month 14 is played with `revenue` in each of 12–14. */
  function atFirstCheckpoint(revenue: number): GameState {
    const s = withMarta(8, 5);
    s.history.push(point(12, revenue), point(13, revenue));
    s.ops.month = 15;
    return s;
  }

  it('meets a target on the 3-month average, not one bad month', () => {
    const s = atFirstCheckpoint(FIRST_TARGET * 1.4);
    const [event] = evaluateCheckpoints(s, 14, FIRST_TARGET * 0.3);
    expect(s.investor?.checkpoints[0]?.status).toBe('met');
    expect(event?.title).toMatch(/Marta is pleased/);
    expect(event?.character).toBe('marta');
    expect(event?.tier).toBe('modal');
  });

  it('first miss: a minimum ad budget for 3 months, and setAdBudget clamps to it', () => {
    let s = atFirstCheckpoint(0);
    s.ops.adBudget = 0;
    const [event] = evaluateCheckpoints(s, 14, 0);
    expect(s.investor?.checkpoints[0]?.status).toBe('missed');
    expect(event?.tone).toBe('bad');
    expect(event?.body).toContain('£2,000');
    expect(s.ops.adBudget).toBe(ANGEL_AD_FLOOR);
    expect(adFloor(s)).toBe(ANGEL_AD_FLOOR);
    expect(setAdBudget(s, 0).ops.adBudget).toBe(ANGEL_AD_FLOOR);
    expect(setAdBudget(s, 5_000).ops.adBudget).toBe(5_000);
    expect(s.ownership).toBeCloseTo(withMarta(8, 5).ownership);

    // It holds for months 15–17 and lifts after month 17 is played.
    for (let m = 15; m < 15 + ANGEL_FLOOR_MONTHS; m++) {
      expect(adFloor(s)).toBe(ANGEL_AD_FLOOR);
      s.ops.month = m + 1;
      evaluateCheckpoints(s, m, 0);
    }
    expect(adFloor(s)).toBe(0);
    s = setAdBudget(s, 0);
    expect(s.ops.adBudget).toBe(0);
  });

  it('puts the ad budget back to what the player had when the floor ends', () => {
    const s = atFirstCheckpoint(0);
    s.ops.adBudget = 500;
    evaluateCheckpoints(s, 14, 0);
    for (let m = 15; m < 15 + ANGEL_FLOOR_MONTHS; m++) {
      s.ops.month = m + 1;
      evaluateCheckpoints(s, m, 0, ANGEL_AD_FLOOR);
    }
    expect(s.ops.adBudget).toBe(500);
  });

  it('keeps a budget the player raised above the floor when it ends', () => {
    const s = atFirstCheckpoint(0);
    s.ops.adBudget = 0;
    evaluateCheckpoints(s, 14, 0);
    s.ops.adBudget = 3_000;
    for (let m = 15; m < 15 + ANGEL_FLOOR_MONTHS; m++) {
      s.ops.month = m + 1;
      evaluateCheckpoints(s, m, 0, 3_000);
    }
    expect(s.ops.adBudget).toBe(3_000);
  });

  it('restores the earlier budget when a met target lifts the floor', () => {
    const s = atFirstCheckpoint(0);
    s.ops.adBudget = 250;
    evaluateCheckpoints(s, 14, 0);
    const cp = s.investor?.checkpoints[1];
    if (cp) cp.month = 16;
    s.history.push(point(14, 0), point(15, 50_000));
    s.ops.month = 17;
    evaluateCheckpoints(s, 16, 50_000);
    expect(s.ops.adBudget).toBe(250);
  });

  it('counts the ad spend the floor forced on the player', () => {
    const s = atFirstCheckpoint(0);
    s.ops.adBudget = 500;
    evaluateCheckpoints(s, 14, 0);
    s.ops.month = 16;
    evaluateCheckpoints(s, 15, 0, ANGEL_AD_FLOOR);
    expect(s.investor?.forcedAdSpend).toBe(ANGEL_AD_FLOOR - 500);
  });

  it('meeting a later target lifts an active floor', () => {
    const s = atFirstCheckpoint(0);
    evaluateCheckpoints(s, 14, 0);
    const cp = s.investor?.checkpoints[1];
    if (cp) cp.month = 16;
    s.history.push(point(14, 0), point(15, 50_000));
    s.ops.month = 17;
    evaluateCheckpoints(s, 16, 50_000);
    expect(s.investor?.checkpoints[1]?.status).toBe('met');
    expect(adFloor(s)).toBe(0);
  });

  it('second and later misses each move a flat 5 points of the company to Marta', () => {
    const s = atFirstCheckpoint(0);
    evaluateCheckpoints(s, 14, 0);
    const before = s.ownership;
    s.ops.month = 21;
    const [event] = evaluateCheckpoints(s, 20, 0);
    expect(ANGEL_PENALTY_POINTS).toBe(0.05);
    expect(s.ownership).toBeCloseTo(before - 0.05);
    expect(event?.body).toMatch(/anti-dilution/);
    expect(event?.body).toContain('moves 5% of the company from you to her');
    expect(event?.data.taken).toBeCloseTo(0.05);
    s.ops.month = 27;
    evaluateCheckpoints(s, 26, 0);
    expect(s.ownership).toBeCloseTo(before - 0.1);
    expect(s.investor?.equityLost).toBeCloseTo(0.1);
    const lines = s.feed.filter((f) => f.text.includes('Marta took'));
    expect(lines).toHaveLength(2);
    for (const f of lines) expect(f.text).toContain('Marta took 5% of the company');
    expect(ownershipNote(s)).toBe('Marta took 10% for missed targets (anti-dilution clause).');
    expect(pendingCheckpoints(s)).toEqual([]);
  });

  it('never takes the founder below nothing', () => {
    const s = atFirstCheckpoint(0);
    evaluateCheckpoints(s, 14, 0);
    s.ownership = 0.03;
    s.ops.month = 21;
    evaluateCheckpoints(s, 20, 0);
    expect(s.ownership).toBe(0);
    expect(s.investor?.equityLost).toBeCloseTo(0.03);
  });

  it('states the same flat 5% in the offer', () => {
    expect(offerOf(readyForMarta(8, 5)).body).toContain(
      'she takes 5% of the company from your share each time',
    );
  });

  it('charges her minimum ad budget even with nothing in the warehouse', () => {
    let s = atFirstCheckpoint(0);
    evaluateCheckpoints(s, 14, 0);
    expect(adFloor(s)).toBe(ANGEL_AD_FLOOR);
    s.ops.stock = 0;
    s.ops.orders = [];
    const cash = s.ops.cash;
    const { state, report } = endMonth(s);
    expect(report.core.ads).toBe(ANGEL_AD_FLOOR);
    expect(report.core.unitsWeb).toBe(0);
    expect(cash - state.ops.cash).toBeGreaterThanOrEqual(ANGEL_AD_FLOOR);
    // Without her floor, an empty warehouse still pauses the player's own ads.
    s = withMarta(8, 5);
    s.ops.stock = 0;
    expect(endMonth(s).report.core.ads).toBe(0);
  });

  it('names the equity lost and the forced ad spend in the post-mortem', () => {
    const s = atFirstCheckpoint(0);
    evaluateCheckpoints(s, 14, 0);
    s.ops.month = 16;
    evaluateCheckpoints(s, 15, 0, ANGEL_AD_FLOOR);
    s.ops.month = 21;
    evaluateCheckpoints(s, 20, 0);
    const [lesson] = investorLessons(s);
    expect(lesson?.title).toMatch(/Marta's growth targets/);
    expect(lesson?.body).toMatch(/ad spend/);
    expect(lesson?.body).toMatch(/% of the company/);
    expect(investorLessons(withMarta(8, 5))).toEqual([]);
  });
});

describe('checkpoints in a played game', () => {
  /** Careful play that always takes Marta's money, until she is on board and skipping is open. */
  function playUntilSkippable(): GameState {
    for (let seed = 1; seed <= 20; seed++) {
      let s = newGame('lumo', seed);
      while (s.status === 'playing' && s.ops.month < 30) {
        for (const e of blockingEvents(s)) {
          s = respond(
            s,
            e.id,
            e.kind === 'angelOffer' ? 'accept' : (e.choices[0]?.id ?? ACKNOWLEDGE),
          );
        }
        if (s.investor && canSkip(s) === null) return s;
        s = endMonth(careful(s)).state;
      }
    }
    throw new Error('no skippable run with Marta');
  }

  it('stops skip-ahead at a checkpoint, good news included, and resolves it', () => {
    const s = playUntilSkippable();
    // A checkpoint this month that the shop is sure to meet: no bad news to stop on.
    const cp = s.investor?.checkpoints.find((c) => c.status === 'pending');
    if (!cp) throw new Error('no pending checkpoint');
    cp.month = s.ops.month;
    cp.target = 0;
    const result = skipAhead(s, 12);
    expect(result.reports).toHaveLength(1);
    expect(result.reports[0]?.events.some((e) => e.kind === 'angelCheckpoint')).toBe(true);
    expect(result.state.investor?.checkpoints.find((c) => c.month === cp.month)?.status).toBe(
      'met',
    );
  });
});
