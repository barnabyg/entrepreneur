import { describe, expect, it } from 'vitest';
import { careful } from './bots';
import { applyGrant } from './grant';
import { blockingEvents, buildPrototype, buyResearch, endMonth, newGame, respond } from './game';
import { ANGEL_OFFER } from './angel';
import { ACKNOWLEDGE, raiseEvent } from './events';
import { stream } from './rng';
import { askFamily, quitDayJob } from './funding';
import { chooseMaterial } from './design';
import { chooseMethod, commissionTooling } from './manufacturing';
import { findLessons } from './postmortem';
import { designTruth } from './designTruth';
import { productById } from './products';
import type { GameEvent, GameState } from './state';
import { midSentence } from './format';

function playOut(s: GameState, strategy: (s: GameState) => GameState = (x) => x): GameState {
  let state = s;
  while (state.status === 'playing') state = endMonth(strategy(state)).state;
  return state;
}

function advance(s: GameState, months: number): GameState {
  let state = s;
  for (let i = 0; i < months; i++) state = endMonth(state).state;
  return state;
}

const titles = (s: GameState) => findLessons(s).map((l) => l.title);

describe('lesson: tooling before demand was proven', () => {
  it('fires when a mould bought on guesses goes down with the company', () => {
    let s = quitDayJob(newGame('sprig', 4));
    s = buildPrototype(chooseMaterial(s, 'glass'));
    s.ops.cash += 20_000;
    // A mould straight after the prototype, on nothing but gut feeling about demand.
    s = commissionTooling(chooseMethod(advance(s, 2), 'injection'));
    expect(s.design.firstTooling?.demandUntested).toBe(true);
    const end = playOut(s);
    expect(end.status).toBe('lost');
    expect(titles(end)).toContain('on tooling before anyone had bought one');
  });

  it('stays quiet when the mould came after real sales evidence', () => {
    let s = quitDayJob(newGame('sprig', 4));
    s = buildPrototype(chooseMaterial(s, 'glass'));
    s.ops.cash += 50_000;
    s = advance(s, 2);
    // Pretend the research is in: every demand estimate is tight.
    for (const f of ['wtp', 'market', 'cac'] as const) s.knowledge[f].sigma = 0.1;
    s = commissionTooling(chooseMethod(s, 'injection'));
    const end = playOut(s);
    expect(titles(end)).not.toContain('on tooling before anyone had bought one');
  });
});

describe('lesson: a material that hurt margin or quality', () => {
  const ranked = (seed: number) => {
    const s = newGame('lumo', seed);
    const truth = designTruth(chooseMaterial(s, productById('lumo').materials[0]?.id ?? ''));
    return [...truth.materials].sort((a, b) => a.margin - b.margin);
  };

  it('names the material and the better alternative', () => {
    const [worst, , top] = ranked(9);
    if (!worst || !top) throw new Error('needs three materials');
    const end = chooseMaterial(newGame('lumo', 9), worst.id);
    const lesson = findLessons(end).find((l) => l.title.includes('lost by choosing'));
    expect(lesson?.title).toContain(midSentence(worst.name));
    expect(lesson?.body).toContain(midSentence(top.name));
  });

  it('stays quiet when the best material was chosen', () => {
    const top = ranked(9).at(-1);
    const end = chooseMaterial(newGame('lumo', 9), top?.id ?? '');
    expect(findLessons(end).some((l) => l.title.includes('lost by choosing'))).toBe(false);
  });
});

describe('truth reveal for the design', () => {
  it('compares the chosen material and method with the alternatives', () => {
    let s = chooseMaterial(newGame('snug', 2), 'bamboo');
    s = chooseMethod(s, 'overseas');
    const truth = designTruth(s);
    expect(truth.materials.map((m) => m.chosen)).toEqual(
      productById('snug').materials.map((m) => m.id === 'bamboo'),
    );
    expect(truth.methods.find((m) => m.chosen)?.id).toBe('overseas');
    // The chosen rows are the world's own truth.
    expect(truth.methods.find((m) => m.chosen)?.unitCost).toBe(s.world.unitCost);
    // Alternatives differ from the chosen design.
    expect(new Set(truth.methods.map((m) => m.unitCost)).size).toBe(3);
  });

  it('does not depend on which material was picked first', () => {
    const a = designTruth(chooseMaterial(newGame('snug', 2), 'bamboo'));
    const b = designTruth(
      chooseMaterial(chooseMaterial(newGame('snug', 2), 'recycledMesh'), 'bamboo'),
    );
    for (const [i, m] of a.materials.entries()) {
      expect(b.materials[i]?.unitCost).toBeCloseTo(m.unitCost, 6);
      expect(b.materials[i]?.wtp).toBeCloseTo(m.wtp, 6);
    }
  });
});

describe('lesson: a funding route too slow or too expensive', () => {
  it('fires when the cash ran out while the grant panel was still deciding', () => {
    let s = buildPrototype(chooseMaterial(quitDayJob(newGame('sprig', 3)), 'glass'));
    s = endMonth(s).state;
    s = applyGrant(s); // Decided at the end of month 4; the cash runs out in month 3.
    const end = playOut(s);
    expect(end.status).toBe('lost');
    expect(titles(end)).toContain('waiting on a grant decision when the cash ran out');
  });

  it('fires when a winner gave away a big share for money', () => {
    // A careful win that pitched Marta after launch and took her money.
    const end = playOut(newGame('lumo', 2), careful);
    expect(end.status).toBe('won');
    expect(end.stats.investorTaken).toBe(true);
    // A third of the company sold: her stake, plus a later miss's dilution.
    end.ownership = 0.65;
    if (end.investor) end.investor.stake = 0.35;
    expect(titles(end)).toContain('of the company given away for funding');
  });

  it('stays quiet for a founder who kept the company', () => {
    const end = playOut(quitDayJob(newGame('sprig', 3)));
    expect(titles(end).some((t) => t.includes('given away') || t.includes('grant decision'))).toBe(
      false,
    );
  });
});

describe('lesson: a rival launched while keeping the day job', () => {
  it('fires when a rival beat a part-time founder to market', () => {
    const end = playOut(newGame('lumo', 1));
    expect(end.funding.rivalMonth).not.toBeNull();
    expect(titles(end)).toContain('a rival launched first');
  });

  it('cannot happen to a founder who went full time', () => {
    const end = playOut(quitDayJob(newGame('lumo', 1)));
    expect(end.funding.rivalMonth).toBeNull();
    expect(titles(end)).not.toContain('a rival launched first');
  });
});

describe('lesson: turning down money the company needed', () => {
  /** Run 2 of the playtest: Snug in bamboo, full time, family loan, researched, prototype, and
   * an offer from Marta on the table (raised directly: she now offers only after a pitch). */
  function boldStart(): GameState {
    let s = askFamily(quitDayJob(newGame('snug', 17094)));
    s = chooseMaterial(s, 'bamboo');
    s = buyResearch(buyResearch(s, 'desk'), 'survey');
    s = buildPrototype(s);
    raiseEvent(s, ANGEL_OFFER, stream(s.seed, 'angel', 'test'));
    return s;
  }

  /** Play to the end, answering the angel with `angel` and everything else with its first choice. */
  function playAnswering(s: GameState, angel: string, tweak?: (e: GameEvent) => void): GameState {
    let state = s;
    while (state.status === 'playing') {
      for (const e of blockingEvents(state)) {
        if (e.kind === 'angelOffer') tweak?.(e);
        const choice = e.kind === 'angelOffer' ? angel : (e.choices[0]?.id ?? ACKNOWLEDGE);
        state = respond(state, e.id, choice);
      }
      state = endMonth(state).state;
    }
    return state;
  }

  it('names the declined offer, its amount and month, when it would have covered the gap', () => {
    const end = playAnswering(boldStart(), 'decline');
    expect(end.status).toBe('lost');
    const lesson = findLessons(end).find((l) => l.title.startsWith('turned down'));
    // Her smallest cheque, for a shop with no sales yet.
    expect(lesson?.big).toBe('£25,000');
    expect(lesson?.title).toMatch(/turned down in month \d+/);
    expect(lesson?.body).toContain('Marta');
    // It is the decisive mistake, so the post-mortem leads with it.
    expect(findLessons(end)[0]).toEqual(lesson);
  });

  it('stays quiet when the offer was taken', () => {
    const end = playAnswering(boldStart(), 'accept');
    expect(titles(end).some((t) => t.startsWith('turned down'))).toBe(false);
  });

  it('stays quiet when the offer was too small to have saved the company', () => {
    const end = playAnswering(boldStart(), 'decline', (e) => {
      e.data.amount = 500;
    });
    expect(end.status).toBe('lost');
    expect(titles(end).some((t) => t.startsWith('turned down'))).toBe(false);
  });
});

describe('lesson: turning down money, when an unpaid tax bill ended the run', () => {
  /** Closed in month 20 over a £10,000 VAT bill with £3,000 in the bank; an angel was declined. */
  function woundUp(offer: number, instalment?: number): GameState {
    const s = structuredClone(newGame('sprig', 1));
    s.status = 'lost';
    s.ops.month = 21;
    s.ops.cash = 3_000;
    const bill = {
      id: 'vat-6',
      kind: 'vat' as const,
      label: 'Q6 VAT',
      period: 6,
      dueMonth: 20,
      amount: 10_000,
      status: 'missed' as const,
      sales: 60_000,
      firstMonth: 16,
      lastMonth: 18,
    };
    s.tax.bills.push(bill);
    s.tax.failed = bill;
    if (instalment) s.tax.plan = { billId: bill.id, instalment, months: [20, 21] };
    s.funding.declined.push({
      kind: 'angelOffer',
      month: 8,
      amount: offer,
      share: 0.2,
      payment: 0,
    });
    return s;
  }

  const declined = (s: GameState) => findLessons(s).find((l) => l.title.startsWith('turned down'));

  it('names the bill and the gap to it, not a cash-out', () => {
    const body = declined(woundUp(20_000))?.body ?? '';
    expect(body).not.toMatch(/cash ran out/);
    expect(body).toContain('Q6 VAT');
    expect(body).toContain('£7,000 short');
    // £3,000 + £20,000 - £10,000.
    expect(body).toContain('£13,000 to spare');
  });

  it('measures the gap to a missed plan instalment', () => {
    const body = declined(woundUp(20_000, 4_000))?.body ?? '';
    expect(body).toContain('£1,000 short');
    expect(body).toContain('£19,000 to spare');
  });

  it('stays quiet when the offer would not have paid the bill', () => {
    expect(declined(woundUp(5_000))).toBeUndefined();
  });
});
