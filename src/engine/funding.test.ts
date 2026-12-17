import { describe, expect, it } from 'vitest';
import { scheduledBills } from './bills';
import { chooseMaterial } from './design';
import { forecastCash, outOfCashMonth } from './forecast';
import { gbp } from './format';
import { chooseMethod, orderSizes } from './manufacturing';
import { PRODUCTS } from './products';
import { OVERHEAD_PRE_LAUNCH } from './economics';
import { buildPrototype, buyResearch, canOrder, endMonth, newGame, orderQuote } from './game';
import {
  askFamily,
  canAskFamily,
  DAY_JOB_INCOME,
  familyLoanPayment,
  familyOffer,
  fundingNeed,
  quitDayJob,
} from './funding';
import { mentorTip } from './mentor';
import { checkOffers } from './events';
import { analyse } from './postmortem';
import { stream } from './rng';
import { currentStage, STAGES, stagesDone } from './roadmap';
import type { GameState } from './state';

function advance(s: GameState, months: number): GameState {
  let state = s;
  for (let i = 0; i < months; i++) state = endMonth(state).state;
  return state;
}

describe('starting cash and the day job', () => {
  it('starts with £15,000 of savings', () => {
    expect(newGame('sprig', 1).ops.cash).toBe(15_000);
  });

  it('pays the day job salary each month while kept', () => {
    const { state } = endMonth(newGame('sprig', 1));
    expect(state.ops.cash).toBe(15_000 - OVERHEAD_PRE_LAUNCH + DAY_JOB_INCOME);
  });

  it('stops the salary after quitting', () => {
    const { state } = endMonth(quitDayJob(newGame('sprig', 1)));
    expect(state.ops.cash).toBe(15_000 - OVERHEAD_PRE_LAUNCH);
  });
});

describe('cash pressure at the start', () => {
  const fan = (s: GameState) =>
    forecastCash(s.ops, s.knowledge, s.seed, 12, 140, scheduledBills(s));

  it('forecasts cash running out within 8 to 10 months on the day job, doing nothing', () => {
    for (const p of PRODUCTS) {
      const s = newGame(p.id, 1);
      const out = outOfCashMonth(fan(s));
      expect(out).not.toBeNull();
      expect(out).toBeGreaterThanOrEqual(9);
      expect(out).toBeLessThanOrEqual(11);
    }
  });

  it('forecasts about five months full time', () => {
    const s = quitDayJob(newGame('sprig', 1));
    const out = outOfCashMonth(fan(s));
    expect(out).toBeGreaterThanOrEqual(5);
    expect(out).toBeLessThanOrEqual(7);
  });

  it('cannot reach a sensible first batch on savings alone, even with no research', () => {
    for (const p of PRODUCTS) {
      for (const dayJob of [true, false]) {
        let s = newGame(p.id, 1);
        if (!dayJob) s = quitDayJob(s);
        s = buildPrototype(chooseMethod(chooseMaterial(s, p.materials[0]?.id ?? ''), 'smallBatch'));
        while (s.prototype.status !== 'done' && s.ops.cash >= 0) s = endMonth(s).state;
        // A sensible first batch: enough to sell for a while, not a hundred test units.
        const sensible = orderSizes(s).find((q) => q >= 250) ?? 0;
        expect(canOrder(s, sensible)).not.toBeNull();
        // Even a 100-unit test batch would leave less than a month of running costs.
        expect(s.ops.cash - orderQuote(s, 100).deposit).toBeLessThan(OVERHEAD_PRE_LAUNCH);
      }
    }
  });

  it('the mentor quotes what the smallest batch really needs up front', () => {
    const s = newGame('sprig', 1);
    const tip = mentorTip(s);
    expect(tip).toMatch(/won't get you to a factory order/);
    const upfront = fundingNeed(s);
    expect(upfront.units).toBe(100);
    expect(tip).toContain(gbp(upfront.upFront));
  });
});

describe('stage pace', () => {
  it('doubles the prototype time while keeping the day job', () => {
    const s = advance(buildPrototype(chooseMaterial(newGame('sprig', 2), 'glass')), 2);
    expect(s.prototype.status).toBe('building');
    expect(advance(s, 2).prototype.status).toBe('done');
  });

  it('restores the normal pace after quitting', () => {
    const s = advance(buildPrototype(chooseMaterial(quitDayJob(newGame('sprig', 2)), 'glass')), 2);
    expect(s.prototype.status).toBe('done');
  });

  it('speeds up work in progress when you quit halfway', () => {
    // Four months at half pace; after one, the remaining three take two at full pace.
    let s = advance(buildPrototype(chooseMaterial(newGame('sprig', 2), 'glass')), 1);
    s = advance(quitDayJob(s), 2);
    expect(s.prototype.status).toBe('done');
  });

  it('doubles research time too while keeping the day job', () => {
    const partTime = advance(buyResearch(newGame('sprig', 2), 'desk'), 1);
    expect(partTime.knowledge.market.source).toBe('Gut feeling');
    expect(advance(partTime, 1).knowledge.market.source).toBe('Desk research');
    const fullTime = advance(buyResearch(quitDayJob(newGame('sprig', 2)), 'desk'), 1);
    expect(fullTime.knowledge.market.source).toBe('Desk research');
  });

  it('speeds up research under way when you quit', () => {
    const s = advance(buyResearch(newGame('sprig', 2), 'survey'), 1);
    expect(s.knowledge.wtp.source).toBe('Gut feeling');
    expect(advance(quitDayJob(s), 1).knowledge.wtp.source).toBe('Customer survey');
  });
});

describe('rival launch', () => {
  const rivals = (prepare: (s: GameState) => GameState) => {
    let count = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = advance(prepare(newGame('lumo', seed)), 10);
      if (s.feed.some((f) => f.text === 'A rival got there first')) count++;
    }
    return count;
  };

  it('can beat a part-time founder to market', () => {
    expect(rivals((s) => s)).toBeGreaterThan(0);
  });

  it('never fires for a full-time founder', () => {
    expect(rivals(quitDayJob)).toBe(0);
  });

  it('is a full pop-up that waits to be acknowledged', () => {
    for (let seed = 1; seed <= 40; seed++) {
      let s = newGame('lumo', seed);
      for (let m = 0; m < 10; m++) {
        const { state, report } = endMonth(s);
        const rival = report.events.find((e) => e.kind === 'rivalLaunch');
        if (rival) {
          expect(rival.tier).toBe('modal');
          expect(state.inbox.map((e) => e.id)).toContain(rival.id);
          return;
        }
        s = state;
      }
    }
    throw new Error('no rival launched in 40 seeds');
  });
});

describe('friends and family', () => {
  it('adds £10,000–20,000 of cash for a small stake', () => {
    const s = newGame('snug', 11);
    const after = askFamily(s);
    const added = after.ops.cash - s.ops.cash;
    expect(added).toBeGreaterThanOrEqual(10_000);
    expect(added).toBeLessThanOrEqual(20_000);
    expect(added % 1_000).toBe(0);
    expect(after.ownership).toBeLessThan(1);
    expect(after.ownership).toBeGreaterThan(0.85);
    expect(added).toBe(familyOffer(s).amount);
  });

  it('can lend the money instead, for no stake, repaid monthly', () => {
    const s = newGame('snug', 11);
    const after = askFamily(s, 'loan');
    const amount = familyOffer(s).amount;
    expect(after.ops.cash - s.ops.cash).toBe(amount);
    expect(after.ownership).toBe(1);
    expect(after.funding.family).toMatchObject({ terms: 'loan', share: 0, amount });
    const loan = after.ops.loans[0];
    expect(loan?.balance).toBe(amount);
    expect(loan?.personalGuarantee).toBe(false);
    expect(loan?.monthlyPayment).toBeCloseTo(familyLoanPayment(amount), 6);
    // Repayments start with the next month's turn.
    const { report } = endMonth(after);
    expect(report.core.loanPayments).toBeCloseTo(familyLoanPayment(amount), 6);
    expect(canAskFamily(after)).not.toBeNull();
  });

  it('can only be asked once', () => {
    const once = askFamily(newGame('snug', 11));
    expect(canAskFamily(once)).not.toBeNull();
    expect(askFamily(once)).toBe(once);
  });

  it('is deterministic per seed', () => {
    expect(familyOffer(newGame('snug', 5))).toEqual(familyOffer(newGame('snug', 5)));
  });

  it('names whose savings were lost when the company fails', () => {
    let s = askFamily(newGame('sprig', 3));
    s = { ...s, ops: { ...s.ops, cash: -50_000 } };
    const { state } = endMonth(s);
    expect(state.status).toBe('lost');
    const lesson = analyse(state).lessons.find((l) => l.title.includes('savings'));
    expect(lesson?.title).toContain(familyOffer(s).whose);
  });

  it('is not mentioned when the company survives', () => {
    const s = advance(askFamily(newGame('sprig', 3)), 1);
    expect(analyse(s).lessons.some((l) => l.title.includes('savings'))).toBe(false);
  });
});

describe('roadmap and mentor', () => {
  it('has a Funding stage after the prototype, done once outside money comes in', () => {
    expect(STAGES.indexOf('funding')).toBe(STAGES.indexOf('prototype') + 1);
    const s = newGame('sprig', 1);
    expect(stagesDone(s).funding).toBe(false);
    expect(stagesDone(askFamily(s)).funding).toBe(true);
    expect(currentStage(s)).toBe('research');
  });

  it('warns early that savings will not cover a factory order', () => {
    expect(mentorTip(newGame('sprig', 1))).toMatch(/won't get you to a factory order/);
    expect(mentorTip(advance(newGame('sprig', 1), 3))).not.toMatch(
      /won't get you to a factory order/,
    );
  });
});

describe('the angel offer', () => {
  it('shows current ownership on the decline option after an earlier stake was sold', () => {
    const s = askFamily(newGame('snug', 11));
    s.prototype.status = 'done';
    for (const f of ['wtp', 'market', 'cac'] as const) s.knowledge[f].sigma = 0.1;
    const [offer] = checkOffers(s, stream(1, 'angel'));
    expect(offer?.kind).toBe('angelOffer');
    const kept = Math.round(s.ownership * 100);
    expect(kept).toBeLessThan(100);
    const decline = offer?.choices.find((c) => c.id === 'decline');
    expect(decline?.detail).toBe(`Keep ${kept}%. She may not ask again.`);
  });
});
