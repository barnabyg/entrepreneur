import { describe, expect, it } from 'vitest';
import {
  ANGEL_APPETITE,
  ANGEL_MAX_PITCHES,
  ANGEL_MIN_SALES_MONTHS,
  ANGEL_RETRY_MONTHS,
  angelCase,
  angelTerms,
  canPitchAngel,
  chanceWords,
  pitchAngel,
} from './angel';
import { BANK_APPETITE } from './businessCase';
import { alwaysAcceptAngel, reckless } from './bots';
import { expectedDemand } from './economics';
import { endMonth, newGame, respond } from './game';
import { believedFacts } from './knowledge';
import { findLessons } from './postmortem';
import { PRODUCTS } from './products';
import type { GameState, HistoryPoint } from './state';
import { upcoming } from './upcoming';

/** A shop launched in month 2 that has sold `revenues` in months 2, 3, ..., with stock left
 * every month and online sales matching the founder's own estimate. */
function shop(revenues: number[], productId = 'sprig'): GameState {
  const s = newGame(productId, 3);
  s.prototype.status = 'done';
  for (const f of ['wtp', 'market', 'cac', 'unitCost'] as const) {
    s.knowledge[f] = { median: s.world[f], sigma: 0.1, source: 'Your sales data' };
  }
  s.stats.launchMonth = 2;
  s.ops.stock = 2_000;
  s.ops.stockValue = 2_000 * s.world.unitCost;
  const believed = expectedDemand(s.ops, believedFacts(s.knowledge)).web;
  s.history = revenues.map((revenue, i): HistoryPoint => ({
    month: i + 2,
    cash: 30_000,
    revenue,
    operatingProfit: 0,
    recurringCashFlow: 0,
    unitsSold: Math.round(revenue / s.ops.price),
    unitsWeb: Math.round(believed),
    unitsRetail: 0,
    stock: 500,
    luck: 0.5,
  }));
  s.ops.month = revenues.length + 2;
  s.ops.cash = 30_000;
  return s;
}

describe('when Marta will hear a pitch', () => {
  it(`opens only after ${ANGEL_MIN_SALES_MONTHS} months of sales`, () => {
    expect(canPitchAngel(newGame('sprig', 3))).toMatch(/only backs products that are already/);
    expect(canPitchAngel(shop([4_000]))).toBe(
      'Marta only backs products that are already selling: 2 more months of sales',
    );
    expect(canPitchAngel(shop([4_000, 4_000]))).toMatch(/1 more month of sales$/);
    expect(canPitchAngel(shop([4_000, 4_000, 4_000]))).toBeNull();
    const before = shop([4_000, 4_000]);
    expect(pitchAngel(before)).toBe(before);
  });

  it('answers at the end of the month, as a pending application shown in Coming up', () => {
    const s = pitchAngel(shop([4_000, 4_000, 4_000]));
    const pitch = s.funding.applications.find((a) => a.kind === 'angel');
    expect(pitch).toMatchObject({ status: 'pending', decideMonth: s.ops.month });
    expect(canPitchAngel(s)).toBe('Marta is deciding');
    expect(upcoming(s)).toContainEqual(
      expect.objectContaining({ kind: 'application', label: "Marta's answer", month: 5 }),
    );
    const { state } = endMonth(s);
    expect(state.funding.applications.find((a) => a.kind === 'angel')?.status).not.toBe('pending');
    expect(state.inbox.some((e) => e.kind === 'angelOffer' || e.kind === 'angelRejected')).toBe(
      true,
    );
  });

  it(`makes the founder wait ${ANGEL_RETRY_MONTHS} months after a no, and hears ${ANGEL_MAX_PITCHES} pitches at most`, () => {
    let s = shop([4_000, 4_000, 4_000]);
    s = pitchAngel(s);
    const first = s.funding.applications.find((a) => a.kind === 'angel');
    if (!first) throw new Error('no pitch');
    first.status = 'rejected';
    first.roll = 0.99;
    expect(canPitchAngel(s)).toBe(`Marta will hear you again in month ${5 + ANGEL_RETRY_MONTHS}`);
    s.ops.month = 5 + ANGEL_RETRY_MONTHS;
    expect(canPitchAngel(s)).toBeNull();
    s = pitchAngel(s);
    const second = s.funding.applications.filter((a) => a.kind === 'angel')[1];
    if (!second) throw new Error('no second pitch');
    second.status = 'rejected';
    s.ops.month += ANGEL_RETRY_MONTHS;
    expect(canPitchAngel(s)).toBe('Marta will not hear another pitch');
  });
});

describe('how Marta decides', () => {
  it('is stricter than the bank', () => {
    expect(ANGEL_APPETITE.floor).toBeLessThan(BANK_APPETITE.floor);
    expect(ANGEL_APPETITE.ceiling).toBeLessThan(BANK_APPETITE.ceiling);
  });

  it('gives a shop that has merely launched well under an even chance', () => {
    const c = angelCase(shop([3_000, 3_000, 3_000]));
    expect(c.chance).toBeLessThan(0.35);
    expect(c.weakest).toBe('Marta wants to see growth: revenue has been flat for 3 months.');
    expect(chanceWords(c.chance)).toMatch(/no/);
  });

  it('is likely to back a shop growing steadily with sound margins', () => {
    const c = angelCase(shop([4_000, 5_000, 6_500, 8_000, 10_000, 12_500]));
    expect(c.chance).toBeGreaterThan(0.5);
    expect(chanceWords(c.chance)).toMatch(/yes/);
  });

  it('names the weakest number in plain words', () => {
    const falling = angelCase(shop([9_000, 8_000, 7_000, 6_000, 5_000, 4_000]));
    expect(falling.weakest).toMatch(/revenue has been falling for 6 months/);
    const small = angelCase(shop([500, 800, 1_200, 1_700, 2_400, 3_300]));
    expect(small.weakest).toMatch(/^Marta wants to see more sales: £2,467 a month/);
  });

  it('says no in a pop-up with her reason and the month to try again', () => {
    let s = pitchAngel(shop([3_000, 3_000, 3_000]));
    for (const a of s.funding.applications) a.chance = 0;
    ({ state: s } = endMonth(s));
    const no = s.inbox.find((e) => e.kind === 'angelRejected');
    expect(no?.tier).toBe('modal');
    expect(no?.character).toBe('marta');
    expect(no?.body).toContain('revenue has been flat for 3 months');
    expect(no?.body).toContain(`pitch her again in month ${5 + ANGEL_RETRY_MONTHS}`);
    const lesson = findLessons(s).find((l) => l.title === 'Marta turned down your pitch');
    expect(lesson?.body).toContain('revenue has been flat for 3 months');
  });
});

describe("Marta's offer", () => {
  it('is priced on trailing revenue, and the amount scales with it', () => {
    const small = angelTerms(shop([3_000, 3_000, 3_000]));
    const big = angelTerms(shop([15_000, 15_000, 15_000]));
    expect(small.preMoney).toBe(60_000);
    expect(big.preMoney).toBe(270_000);
    expect(big.amount).toBeGreaterThan(small.amount);
    expect(big.share).toBeCloseTo(big.amount / (big.preMoney + big.amount));
  });

  it('can be turned down, and the post-mortem remembers it', () => {
    let s = pitchAngel(shop([4_000, 5_000, 6_500, 8_000, 10_000, 12_500]));
    for (const a of s.funding.applications) a.chance = 1;
    ({ state: s } = endMonth(s));
    const offer = s.inbox.find((e) => e.kind === 'angelOffer');
    if (!offer) throw new Error('no offer');
    expect(offer.body).toMatch(/She wants £\d[\d,]* a month by month \d+/);
    const declined = respond(s, offer.id, 'decline');
    expect(declined.investor).toBeNull();
    expect(declined.funding.declined).toEqual([
      expect.objectContaining({ kind: 'angelOffer', amount: offer.data.amount }),
    ]);
    const taken = respond(s, offer.id, 'accept');
    expect(taken.stats.investorTaken).toBe(true);
    expect(canPitchAngel(taken)).toBe('Marta is already on board');
  });
});

describe('no angel money before launch', () => {
  it('never arrives before the product has been on sale, whatever the bot answers', () => {
    for (const p of PRODUCTS) {
      for (const bot of [alwaysAcceptAngel, reckless]) {
        for (let seed = 1; seed <= 15; seed++) {
          let s = newGame(p.id, seed);
          while (s.status === 'playing') {
            s = endMonth(bot(s)).state;
            if (s.stats.launchMonth === null) {
              expect(s.stats.investorTaken).toBe(false);
              expect(s.inbox.some((e) => e.kind === 'angelOffer')).toBe(false);
            }
          }
          if (s.investor) {
            expect(s.investor.investedMonth).toBeGreaterThan(
              (s.stats.launchMonth ?? Infinity) + ANGEL_MIN_SALES_MONTHS,
            );
          }
        }
      }
    }
  }, 30_000);
});
