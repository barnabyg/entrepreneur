import { describe, expect, it } from 'vitest';
import { careful, play } from './bots';
import { ACKNOWLEDGE, checkOffers } from './events';
import { blockingEvents, endMonth, MAX_MONTHS, newGame, respond } from './game';
import { startTargets } from './investorTargets';
import { analyse } from './postmortem';
import { stream } from './rng';
import { companyValue, founderScore, payout, preferenceNote } from './score';
import type { GameState, HistoryPoint } from './state';

function advance(s: GameState, months: number): GameState {
  let state = s;
  for (let i = 0; i < months; i++) state = endMonth(state).state;
  return state;
}

function withCash(s: GameState, cash: number): GameState {
  return { ...s, ops: { ...s.ops, cash } };
}

function month(m: number, operatingProfit: number): HistoryPoint {
  return {
    month: m,
    cash: 0,
    revenue: 0,
    operatingProfit,
    recurringCashFlow: 0,
    unitsSold: 0,
    unitsWeb: 0,
    unitsRetail: 0,
    stock: 0,
    luck: null,
  };
}

describe('winning', () => {
  it('is won only at the end of month 36, while still solvent', () => {
    const rich = withCash(newGame('sprig', 11), 1_000_000);
    const almost = advance(rich, MAX_MONTHS - 1);
    expect(almost.status).toBe('playing');
    const done = endMonth(almost).state;
    expect(done.status).toBe('won');
    expect(done.history).toHaveLength(36);
  });

  it('is lost when cash runs out before month 36', () => {
    let s = newGame('sprig', 11);
    while (s.status === 'playing') s = endMonth(s).state;
    expect(s.status).toBe('lost');
    expect(s.history.length).toBeLessThan(36);
  });
});

describe('company value and score', () => {
  it('values a profitable company at four times its trailing annual profit', () => {
    const s = newGame('sprig', 11);
    // Six older loss-making months fall outside the trailing twelve.
    s.history = [
      ...Array.from({ length: 6 }, (_, i) => month(i + 1, -50_000)),
      ...Array.from({ length: 12 }, (_, i) => month(i + 7, 10_000)),
    ];
    expect(companyValue(s)).toBe(480_000);
  });

  it('never values the company below its net assets', () => {
    const s = newGame('sprig', 11);
    s.history = [month(1, -3_000)];
    s.ops.cash = 50_000;
    s.ops.stockValue = 20_000;
    s.ops.receivables = [{ amount: 5_000, dueMonth: 3 }];
    s.ops.loans = [
      {
        name: 'Bank',
        balance: 15_000,
        annualRate: 0.085,
        monthlyPayment: 300,
        monthsLeft: 60,
        personalGuarantee: true,
      },
    ];
    expect(companyValue(s)).toBe(60_000);
  });

  it('is never negative', () => {
    const s = newGame('sprig', 11);
    s.history = [month(1, -3_000)];
    s.ops.cash = -10_000;
    expect(companyValue(s)).toBe(0);
  });

  it("scores the founder's share of the company value", () => {
    const s = newGame('sprig', 11);
    s.history = Array.from({ length: 12 }, (_, i) => month(i + 1, 5_000));
    s.ownership = 0.6;
    expect(founderScore(s)).toBe(144_000);
  });
});

/** A run where Marta put in £80,000 for 25% and the founder holds `ownership`. */
function withMartaStake(ownership = 0.75): GameState {
  const s = newGame('sprig', 11);
  startTargets(s, [], { invested: 80_000, stake: 0.25 });
  s.ownership = ownership;
  return s;
}

describe("Marta's 1x liquidation preference", () => {
  it('scores the profitable case exactly as a plain share of the value', () => {
    const s = withMartaStake();
    s.history = Array.from({ length: 12 }, (_, i) => month(i + 1, 10_000));
    // Her 25% of £480,000 is worth more than her £80,000, so she converts.
    expect(founderScore(s)).toBe(480_000 * 0.75);
    expect(payout(s)).toMatchObject({ investor: 120_000, preference: false });
    expect(preferenceNote(s)).toBeNull();
  });

  it('repays her first when the company is worth little more than its cash', () => {
    const s = withMartaStake();
    s.history = [month(1, -1_000)];
    s.ops.cash = 90_000;
    // Before the preference the founder kept 75% of £90,000: £67,500 for doing nothing.
    expect(payout(s)).toMatchObject({ value: 90_000, investor: 80_000, preference: true });
    expect(founderScore(s)).toBeCloseTo(10_000);
    expect(preferenceNote(s)).toBe(
      'Marta gets her £80,000 back first: investors are repaid before founders when a company is worth little more than its cash. Your share of the £10,000 left is £10,000.',
    );
  });

  it('never pays her more than the company is worth', () => {
    const s = withMartaStake();
    s.history = [month(1, -1_000)];
    s.ops.cash = 30_000;
    expect(payout(s)).toMatchObject({ investor: 30_000, founder: 0 });
    expect(preferenceNote(s)).toMatch(/^Marta takes all £30,000 towards the £80,000 she put in/);
  });

  it('shares what she leaves between the ordinary holders, family included', () => {
    // Founder 60%, Marta 25%, friends and family 15% (ordinary shares, no preference).
    const s = withMartaStake(0.6);
    s.history = [month(1, -1_000)];
    s.ops.cash = 200_000;
    const p = payout(s);
    expect(p.investor).toBe(80_000);
    expect(p.founder).toBeCloseTo((120_000 * 0.6) / 0.75);
    const family = 120_000 - p.founder;
    expect(family).toBeCloseTo((120_000 * 0.15) / 0.75);
  });

  it('meets the plain share where her stake is worth exactly her money', () => {
    const s = withMartaStake();
    s.history = [month(1, -1_000)];
    s.ops.cash = 320_000;
    expect(founderScore(s)).toBeCloseTo(320_000 * 0.75);
    s.ops.cash = 319_000;
    expect(founderScore(s)).toBeCloseTo(239_000);
    expect(founderScore(s)).toBeLessThan(319_000 * 0.75);
  });

  it('scores taking her money and never launching far below a run that launched and sold', () => {
    let idle = newGame('snug', 3);
    idle.prototype.status = 'done';
    for (const f of ['wtp', 'market', 'cac'] as const) idle.knowledge[f].sigma = 0.1;
    const [offer] = checkOffers(idle, stream(1, 'angel'));
    if (!offer) throw new Error('no angel offer');
    idle = respond(idle, offer.id, 'accept');
    while (idle.status === 'playing') {
      for (const e of blockingEvents(idle)) {
        idle = respond(idle, e.id, e.choices[0]?.id ?? ACKNOWLEDGE);
      }
      idle = endMonth(idle).state;
    }
    expect(idle.status).toBe('won');
    expect(idle.stats.unitsSold).toBe(0);
    // Her unspent cash used to count for the founder.
    expect(companyValue(idle) * idle.ownership).toBeGreaterThan(10_000);
    const launched = play(careful, 'snug', 3);
    expect(launched.status).toBe('won');
    expect(launched.score).toBeGreaterThan(50_000);
    expect(founderScore(idle)).toBeLessThan(launched.score / 10);
    const lesson = analyse(idle).lessons.find((l) => l.title === 'repaid to Marta before you');
    expect(lesson?.body).toMatch(/investors are repaid before founders/);
  });
});
