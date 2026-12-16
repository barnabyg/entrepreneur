/** The event deck (dice) and offers (earned by progress). */

import { loanPayment } from './economics';
import { productById } from './products';
import { weightedPick, type Rng } from './rng';
import {
  addFeed,
  isLaunched,
  type Choice,
  type EventKind,
  type GameEvent,
  type GameState,
} from './state';

/** An event as a definition creates it; `raiseEvent` fills in id, month and kind. */
export type EventDraft = Omit<GameEvent, 'id' | 'month' | 'kind'>;

/**
 * A dice event, offer or moment. Definitions outside this file register in `systems.ts`
 * (`systemEvents`) so `respond` can resolve their choices.
 */
export interface EventDef {
  kind: EventKind;
  /** Happens at most once per run. */
  once?: boolean;
  weight: (s: GameState) => number;
  create: (s: GameState, rng: Rng) => EventDraft;
  /** Immediate effect, for events with no choices. */
  onCreate?: (s: GameState, e: GameEvent) => void;
  apply?: (s: GameState, e: GameEvent, choiceId: string) => void;
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-GB');
const selling = (s: GameState) => isLaunched(s) && s.ops.stock > 0;
const info = (): Choice[] => [];

/** How much solid evidence the player has: researched facts plus traction. */
function evidence(s: GameState): number {
  const researched = (['wtp', 'market', 'cac'] as const).filter(
    (f) => s.knowledge[f].sigma <= 0.3,
  ).length;
  return researched + (s.ops.cumulativeSold >= 300 ? 2 : 0);
}

const DECK: EventDef[] = [
  {
    kind: 'blogger',
    weight: (s) => (selling(s) ? 3 : 0),
    create: (s) => ({
      title: 'A popular blogger featured you',
      body: `A lifestyle blogger with a big following posted about the ${productById(s.productId).name}. Expect a burst of sales next month.`,
      character: 'press',
      tone: 'good',
      tier: 'toast',
      choices: info(),
      data: {},
      luck: 'lucky',
    }),
    onCreate: (s) => {
      s.ops.modifiers.push({
        label: 'Blog feature',
        organicMult: 1.8,
        appealMult: 1,
        monthsLeft: 1,
      });
    },
  },
  {
    kind: 'viral',
    weight: (s) => (selling(s) ? 0.6 : 0),
    create: () => ({
      title: 'You went viral',
      body: 'A customer video got millions of views. Next month could be wild, if you have the stock.',
      character: 'press',
      tone: 'good',
      tier: 'toast',
      choices: info(),
      data: {},
      luck: 'lucky',
    }),
    onCreate: (s) => {
      s.ops.modifiers.push({ label: 'Viral video', organicMult: 3, appealMult: 1, monthsLeft: 1 });
    },
  },
  {
    kind: 'pressFeature',
    weight: (s) => (isLaunched(s) ? 1.5 : 0),
    create: () => ({
      title: 'Glowing review in a national paper',
      body: 'A product reviewer called you "the one gadget worth buying this year". Your reputation is up.',
      character: 'press',
      tone: 'good',
      tier: 'toast',
      choices: info(),
      data: {},
      luck: 'lucky',
    }),
    onCreate: (s) => {
      s.ops.reputation = Math.min(5, s.ops.reputation + 0.2);
    },
  },
  {
    kind: 'competitorCut',
    weight: (s) => (selling(s) ? 2 : 0),
    create: (s) => {
      const newPrice = Math.max(5, Math.round(s.ops.price * 0.85));
      return {
        title: 'A rival just undercut you',
        body: `A bigger brand launched a similar product and is selling it 15% below your price. Matching them means dropping to €${newPrice}.`,
        character: 'rival',
        tone: 'bad',
        tier: 'modal',
        choices: [
          {
            id: 'match',
            label: `Match at €${newPrice}`,
            detail: 'Keep your sales, lose margin on every unit.',
          },
          {
            id: 'hold',
            label: 'Hold your price',
            detail: 'Keep your margin; fewer people buy for 3 months.',
          },
        ],
        data: { newPrice },
        luck: 'unlucky',
      };
    },
    apply: (s, e, choice) => {
      if (choice === 'match') {
        s.ops.price = e.data.newPrice ?? s.ops.price;
      } else {
        s.ops.modifiers.push({
          label: 'Rival undercut',
          organicMult: 1,
          appealMult: 0.8,
          monthsLeft: 3,
        });
      }
    },
  },
  {
    kind: 'supplierRise',
    once: true,
    weight: (s) => (s.prototype.status === 'done' ? 1.2 : 0),
    create: () => ({
      title: 'Factory raises prices 10%',
      body: 'Material costs went up. Your next order will cost 10% more per unit.',
      character: 'factory',
      tone: 'bad',
      tier: 'inbox',
      choices: info(),
      data: {},
      luck: 'unlucky',
    }),
    onCreate: (s) => {
      s.world.unitCost *= 1.1;
      s.knowledge.unitCost = {
        ...s.knowledge.unitCost,
        median: s.knowledge.unitCost.median * 1.1,
      };
    },
  },
  {
    kind: 'defectFound',
    weight: (s) =>
      isLaunched(s) && !s.ops.defectFixed && s.world.defect > 0.04
        ? s.world.defect > 0.08
          ? 4
          : 1.5
        : 0,
    create: (s) => {
      const pct = Math.round(s.world.defect * 100);
      return {
        title: 'Customers say it breaks',
        body: `About ${pct}% of units are coming back broken. Refunds are eating your margin and reviews are slipping.`,
        character: 'factory',
        tone: 'bad',
        tier: 'modal',
        choices: [
          {
            id: 'fix',
            label: 'Fix the design (€5,000)',
            detail: 'Returns drop by 80% from next month.',
          },
          {
            id: 'ignore',
            label: 'Live with it',
            detail: 'Save the money. Reputation takes a hit.',
          },
        ],
        data: { cost: 5000 },
        luck: null,
      };
    },
    apply: (s, e, choice) => {
      if (choice === 'fix') {
        const cost = e.data.cost ?? 5000;
        s.ops.cash -= cost;
        s.ledger.prototype += cost;
        s.ops.defectFixed = true;
      } else {
        s.ops.reputation = Math.max(1, s.ops.reputation - 0.3);
        s.stats.defectIgnored = true;
      }
    },
  },
  {
    kind: 'customsDelay',
    weight: (s) => (s.ops.orders.length > 0 ? 1.2 : 0),
    create: () => ({
      title: 'Shipment held at customs',
      body: 'Paperwork problems. Your factory order will arrive a month late.',
      character: 'factory',
      tone: 'bad',
      tier: 'inbox',
      choices: info(),
      data: {},
      luck: 'unlucky',
    }),
    onCreate: (s) => {
      for (const order of s.ops.orders) order.arrivesMonth += 1;
    },
  },
  {
    kind: 'warehouseLeak',
    weight: (s) => (s.ops.stock >= 400 ? 1 : 0),
    create: (s) => {
      const lost = Math.round(s.ops.stock * 0.08);
      return {
        title: 'Warehouse roof leaked',
        body: `${fmt(lost)} units were ruined. Insurance doesn't cover it.`,
        character: 'factory',
        tone: 'bad',
        tier: 'toast',
        choices: info(),
        data: { lost },
        luck: 'unlucky',
      };
    },
    onCreate: (s, e) => {
      const lost = Math.min(s.ops.stock, e.data.lost ?? 0);
      const avg = s.ops.stock > 0 ? s.ops.stockValue / s.ops.stock : 0;
      s.ops.stock -= lost;
      s.ops.stockValue -= lost * avg;
    },
  },
];

const OFFERS: EventDef[] = [
  {
    kind: 'angelOffer',
    // Angels back evidence: real research or real customers.
    weight: (s) => (s.prototype.status === 'done' && evidence(s) >= 2 ? 1 : 0),
    create: (s) => {
      const traction = s.ops.cumulativeSold >= 300;
      const amount = traction ? 120_000 : 80_000;
      const preMoney = Math.round((200_000 + s.stats.revenue * 3) / 10_000) * 10_000;
      const share = amount / (preMoney + amount);
      return {
        title: 'An angel investor wants in',
        body: `Marta Voss has backed three hardware startups. She'll invest €${fmt(amount)} for ${Math.round(share * 100)}% of the company, valuing it at €${fmt(preMoney + amount)}. She expects you to grow fast.`,
        character: 'marta',
        tone: 'offer',
        tier: 'modal',
        choices: [
          { id: 'accept', label: 'Take the money', detail: `Give up ${Math.round(share * 100)}%.` },
          { id: 'decline', label: 'Not now', detail: 'Keep 100%. She may not ask again.' },
        ],
        data: { amount, share },
        luck: null,
      };
    },
    apply: (s, e, choice) => {
      if (choice !== 'accept') return;
      const amount = e.data.amount ?? 0;
      s.ops.cash += amount;
      s.ledger.funding += amount;
      s.ownership *= 1 - (e.data.share ?? 0);
      s.stats.investorTaken = true;
      addFeed(s, `Marta invested €${fmt(amount)}.`, 'good');
    },
  },
  {
    kind: 'bankOffer',
    // Banks lend against a track record: three months of sales.
    weight: (s) => (s.history.filter((h) => h.unitsSold > 0).length >= 3 ? 1 : 0),
    create: () => {
      const amount = 25_000;
      const payment = Math.round(loanPayment(amount, 0.085, 60));
      return {
        title: 'The bank will lend to you',
        body: `Harbour Bank offers €${fmt(amount)} at 8.5% over 5 years: €${fmt(payment)} a month from next month, whatever happens. You'd have to guarantee it personally.`,
        character: 'bank',
        tone: 'offer',
        tier: 'modal',
        choices: [
          { id: 'accept', label: 'Take the loan', detail: 'Cash now, fixed repayments.' },
          { id: 'decline', label: 'No thanks', detail: 'No debt, no guarantee.' },
        ],
        data: { amount, payment },
        luck: null,
      };
    },
    apply: (s, e, choice) => {
      if (choice !== 'accept') return;
      const amount = e.data.amount ?? 0;
      s.ops.cash += amount;
      s.ledger.funding += amount;
      s.ops.loans.push({
        name: 'Harbour Bank',
        balance: amount,
        annualRate: 0.085,
        monthlyPayment: e.data.payment ?? 0,
        monthsLeft: 60,
        personalGuarantee: true,
      });
      s.stats.loanTaken = true;
      addFeed(s, `Borrowed €${fmt(amount)} from Harbour Bank.`, 'neutral');
    },
  },
  {
    kind: 'retailOffer',
    weight: (s) => (s.ops.cumulativeSold >= 300 && !s.ops.retailActive ? 1 : 0),
    create: (s) => ({
      title: 'A shop chain wants to stock you',
      body: `Greenhaus Home wants the ${productById(s.productId).name} in 40 stores. They pay half the retail price, 60 days after delivery.`,
      character: 'retail',
      tone: 'offer',
      tier: 'modal',
      choices: [
        {
          id: 'accept',
          label: 'Sign the deal',
          detail: 'More volume, thinner margin, slow payment.',
        },
        { id: 'decline', label: 'Stay online only', detail: 'Keep full margin.' },
      ],
      data: {},
      luck: null,
    }),
    apply: (s, _e, choice) => {
      if (choice === 'accept') {
        s.ops.retailActive = true;
        addFeed(s, 'Signed with Greenhaus Home.', 'good');
      }
    },
  },
];

/** Choice id sent when the player acknowledges a moment (a modal event with no choices). */
export const ACKNOWLEDGE = 'ok';

/**
 * Create an event from its definition, run its immediate effect and add it to the feed.
 * Events with choices, and modal "moments" with none, wait in the inbox until answered.
 */
export function raiseEvent(s: GameState, def: EventDef, rng: Rng): GameEvent {
  const event: GameEvent = {
    ...def.create(s, rng),
    id: s.nextEventId++,
    month: s.ops.month,
    kind: def.kind,
  };
  def.onCreate?.(s, event);
  if (event.choices.length > 0 || event.tier === 'modal') s.inbox.push(event);
  addFeed(s, event.title, event.tone);
  return event;
}

/** Roll the month's dice: at most one random event. */
export function drawEvent(s: GameState, rng: Rng): GameEvent | null {
  if (rng() > 0.42) return null;
  const def = weightedPick(rng, DECK, (d) =>
    d.once && s.offersMade.includes(d.kind) ? 0 : d.weight(s),
  );
  if (def?.once) s.offersMade.push(def.kind);
  return def ? raiseEvent(s, def, rng) : null;
}

/** Offers earned by progress, each made once. */
export function checkOffers(s: GameState, rng: Rng): GameEvent[] {
  const made: GameEvent[] = [];
  for (const def of OFFERS) {
    if (s.offersMade.includes(def.kind) || def.weight(s) <= 0) continue;
    s.offersMade.push(def.kind);
    made.push(raiseEvent(s, def, rng));
    break; // At most one offer a month keeps the pop-ups special.
  }
  return made;
}

/** Resolve an inbox event. `extraDefs` are definitions owned by other modules. */
export function applyChoice(
  s: GameState,
  eventId: number,
  choiceId: string,
  extraDefs: readonly EventDef[] = [],
): void {
  const event = s.inbox.find((e) => e.id === eventId);
  if (!event) return;
  const def = [...DECK, ...OFFERS, ...extraDefs].find((d) => d.kind === event.kind);
  def?.apply?.(s, event, choiceId);
  s.inbox = s.inbox.filter((e) => e.id !== eventId);
}
