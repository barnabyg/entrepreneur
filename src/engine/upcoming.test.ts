import { describe, expect, it } from 'vitest';
import type { Application } from './applications';
import { scheduledBills } from './bills';
import { careful } from './bots';
import { REST_OF_RUN } from './economics';
import { buyResearch, endMonth, newGame } from './game';
import { startTargets } from './investorTargets';
import { productById } from './products';
import type { GameState } from './state';
import { upcoming, type UpcomingItem, type UpcomingKind } from './upcoming';

/** A new game moved on to month 6, with nothing pending. */
function base(): GameState {
  const s = newGame('sprig', 1);
  s.ops.month = 6;
  return s;
}

function application(kind: Application['kind'], decideMonth: number): Application {
  return {
    kind,
    amount: 20_000,
    appliedMonth: 4,
    decideMonth,
    chance: 0.5,
    precision: 1,
    concerns: [],
    status: 'pending',
    roll: null,
  };
}

const of = (s: GameState, kind: UpcomingKind) => upcoming(s).filter((i) => i.kind === kind);
const brief = (items: UpcomingItem[]) => items.map((i) => [i.month, i.label]);

describe('upcoming', () => {
  it('is empty with nothing pending', () => {
    expect(upcoming(base())).toEqual([]);
  });

  it('lists pending grant and bank decisions, not decided ones', () => {
    const s = base();
    s.funding.applications.push(application('grant', 8), application('bank', 9), {
      ...application('grant', 5),
      status: 'rejected',
    });
    expect(brief(of(s, 'application'))).toEqual([
      [8, 'Grant decision'],
      [9, 'Bank loan decision'],
    ]);
  });

  it('lists research results', () => {
    const s = base();
    s.pendingResearch = [{ kind: 'survey', readyMonth: 7 }];
    expect(brief(of(s, 'research'))).toEqual([[7, 'Customer survey results']]);
  });

  it('lists a prototype being built or refined', () => {
    const s = base();
    s.prototype = { status: 'building', readyMonth: 7, iterating: false };
    expect(of(s, 'prototype')).toEqual([expect.objectContaining({ month: 7 })]);
    s.prototype = { status: 'done', readyMonth: 7, iterating: false };
    expect(of(s, 'prototype')).toEqual([]);
  });

  it('lists the mould or tooling being made', () => {
    const s = base();
    const method = productById('sprig').methods[0];
    if (!method) throw new Error('No method');
    s.design.method = method.id;
    s.design.tooling = { status: 'building', method: method.id, readyMonth: 8 };
    expect(of(s, 'tooling')).toEqual([expect.objectContaining({ month: 8 })]);
  });

  it('lists each stock order by its arrival month', () => {
    const s = base();
    s.ops.orders = [
      { qty: 1_000, unitCost: 5, arrivesMonth: 9, balanceDue: 0 },
      { qty: 500, unitCost: 5, arrivesMonth: 8, balanceDue: 0 },
    ];
    expect(brief(of(s, 'stock'))).toEqual([
      [8, '500 units arrive'],
      [9, '1,000 units arrive'],
    ]);
  });

  it('lists a product upgrade in design', () => {
    const s = base();
    s.growth.upgrade = { status: 'building', readyMonth: 10, uplift: null, estimate: null };
    expect(of(s, 'upgrade')).toEqual([expect.objectContaining({ month: 10 })]);
  });

  it('ends a running crowdfunding campaign this month', () => {
    const s = base();
    s.crowdfunding = { status: 'running', goalUnits: 300, pledgedUnits: 0, success: false };
    expect(of(s, 'campaign')).toEqual([expect.objectContaining({ month: 6 })]);
  });

  it('lists the last month of a sales boost, but not one that lasts the whole run', () => {
    const s = base();
    s.ops.modifiers = [
      { label: 'Blogger feature', organicMult: 2, appealMult: 1, monthsLeft: 3 },
      { label: 'Forever', organicMult: 1, appealMult: 1, monthsLeft: REST_OF_RUN },
    ];
    expect(brief(of(s, 'boost'))).toEqual([[8, 'Blogger feature wears off']]);
  });

  it('lists the final repayment of each loan', () => {
    const s = base();
    s.ops.loans = [
      {
        name: 'Family',
        balance: 5_000,
        annualRate: 0,
        monthlyPayment: 500,
        monthsLeft: 4,
        personalGuarantee: false,
      },
    ];
    expect(brief(of(s, 'loan'))).toEqual([[9, 'Family: last repayment']]);
  });

  it('lists every tax and VAT bill the tax office expects, with its amount', () => {
    const taxBills = (x: GameState) =>
      scheduledBills(x).filter((b) => b.kind === 'tax' || b.kind === 'vat');
    const both = (x: GameState) => new Set(taxBills(x).map((b) => b.kind)).size === 2;
    // The first careful run that sees both a profit tax and a VAT bill coming.
    let s = newGame('sprig', 1);
    for (let seed = 1; seed <= 20 && !both(s); seed++) {
      s = newGame('sprig', seed);
      while (s.status === 'playing' && !both(s)) s = endMonth(careful(s)).state;
    }
    const bills = taxBills(s);
    expect(both(s)).toBe(true);
    const items = upcoming(s).filter((i) => i.kind === 'tax' || i.kind === 'vat');
    const key = (x: { kind: string; month: number; amount?: number }) =>
      `${x.kind} ${x.month} ${x.amount ?? 0}`;
    expect(items.map(key).sort()).toEqual(bills.map(key).sort());
  });

  it('sorts everything by month, earliest first', () => {
    const s = base();
    s.pendingResearch = [{ kind: 'desk', readyMonth: 9 }];
    s.prototype = { status: 'building', readyMonth: 7, iterating: false };
    s.ops.orders = [{ qty: 500, unitCost: 5, arrivesMonth: 8, balanceDue: 0 }];
    s.funding.applications.push(application('grant', 6));
    expect(upcoming(s).map((i) => [i.kind, i.month])).toEqual([
      ['application', 6],
      ['prototype', 7],
      ['stock', 8],
      ['research', 9],
    ]);
  });

  it('keeps an item until the month it resolves has ended, then drops it', () => {
    let s = buyResearch(newGame('sprig', 1), 'desk');
    const ready = of(s, 'research')[0]?.month ?? -1;
    expect(ready).toBeGreaterThanOrEqual(s.ops.month);
    while (s.ops.month < ready) {
      s = endMonth(s).state;
      expect(of(s, 'research')).toHaveLength(1);
    }
    s = endMonth(s).state;
    expect(of(s, 'research')).toEqual([]);
  });

  it("lists Marta's pending growth targets, not resolved ones", () => {
    const s = base();
    startTargets(s, [
      { month: 12, target: 3_000 },
      { month: 18, target: 8_000 },
    ]);
    const first = s.investor?.checkpoints[0];
    if (first) first.status = 'met';
    expect(brief(of(s, 'investor'))).toEqual([[18, "Marta's target: £8,000 a month"]]);
  });
});
