/** The event deck (dice) and offers (earned by progress). */

import { moveCash } from './cashflow';
import { gbp, num, pct } from './format';
import {
  ANGEL_AD_FLOOR,
  ANGEL_FLOOR_MONTHS,
  ANGEL_PENALTY_POINTS,
  describeTargets,
  planCheckpoints,
  startTargets,
} from './investorTargets';
import { customsExposedOrders, delayCustomsOrders } from './manufacturing';
import { productById } from './products';
import { stream, weightedPick, type Rng } from './rng';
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
  /** Months that must pass before a dice event can come up again. */
  cooldown?: number;
  weight: (s: GameState) => number;
  create: (s: GameState, rng: Rng) => EventDraft;
  /** Immediate effect, for events with no choices. */
  onCreate?: (s: GameState, e: GameEvent) => void;
  apply?: (s: GameState, e: GameEvent, choiceId: string) => void;
}

const selling = (s: GameState) => isLaunched(s) && s.ops.stock > 0;
const info = (): Choice[] => [];

/** How many times an event of this kind has been raised this run. */
export function timesSeen(s: GameState, kind: EventKind): number {
  return s.eventHistory[kind]?.count ?? 0;
}

/** The next telling of a recurring event: each comes back in different words. */
export function variant<T>(s: GameState, kind: EventKind, tellings: readonly [T, ...T[]]): T {
  return tellings[timesSeen(s, kind) % tellings.length] ?? tellings[0];
}

/**
 * Like `variant`, but the order of the tellings is drawn once a run from the event's own
 * stream: each still comes back in different words, and no telling is always the third.
 */
export function shuffledVariant<T>(
  s: GameState,
  kind: EventKind,
  tellings: readonly [T, ...T[]],
): T {
  const rng = stream(s.seed, 'event', kind, 'tellings');
  const order = tellings.map((t) => ({ t, key: rng() })).sort((a, b) => a.key - b.key);
  return order[timesSeen(s, kind) % order.length]?.t ?? tellings[0];
}

/** Whether a dice event is still cooling down from its last appearance. */
function coolingDown(s: GameState, def: EventDef): boolean {
  const last = s.eventHistory[def.kind]?.lastMonth;
  return def.cooldown !== undefined && last !== undefined && s.ops.month - last < def.cooldown;
}

/** Evidence an angel needs before making an offer, with a finished prototype. */
export const ANGEL_EVIDENCE = 2;
/** What the angel offers: more once there is real traction. */
export const ANGEL_AMOUNT = 80_000;
export const ANGEL_TRACTION_AMOUNT = 120_000;

/** How much solid evidence the player has: researched facts plus traction. */
export function evidence(s: GameState): number {
  const researched = (['wtp', 'market', 'cac'] as const).filter(
    (f) => s.knowledge[f].sigma <= 0.3,
  ).length;
  return researched + (s.ops.cumulativeSold >= 300 ? 2 : 0);
}

const DECK: EventDef[] = [
  {
    kind: 'blogger',
    cooldown: 6,
    weight: (s) => (selling(s) ? 3 : 0),
    create: (s) => ({
      ...variant(s, 'blogger', [
        {
          title: 'A popular blogger featured you',
          body: `A lifestyle blogger with a big following posted about the ${productById(s.productId).name}. Expect a burst of sales next month.`,
        },
        {
          title: 'A podcast host recommended you',
          body: `The host of a popular podcast said they use the ${productById(s.productId).name} every day. Listeners will come looking next month.`,
        },
        {
          title: 'You made a big gift guide',
          body: `A national website put the ${productById(s.productId).name} in its gift guide. Expect a burst of sales next month.`,
        },
        {
          title: 'An unboxing video took off',
          body: `A video creator with half a million followers unboxed the ${productById(s.productId).name}. Next month should be busy.`,
        },
      ]),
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
    cooldown: 9,
    weight: (s) => (selling(s) ? 0.6 : 0),
    create: (s) => ({
      ...variant(s, 'viral', [
        {
          title: 'You went viral',
          body: 'A customer video got millions of views. Next month could be wild, if you have the stock.',
        },
        {
          title: 'A celebrity was spotted with one',
          body: 'A TV presenter was photographed using yours, and the picture is everywhere. Next month could be wild, if you have the stock.',
        },
      ]),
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
    cooldown: 8,
    weight: (s) => (isLaunched(s) ? 1.5 : 0),
    create: (s) => ({
      ...variant(s, 'pressFeature', [
        {
          title: 'Glowing review in a national paper',
          body: 'A product reviewer called you "the one gadget worth buying this year". Your reputation is up.',
        },
        {
          title: 'A consumer magazine rated you best buy',
          body: 'Their testers tried six rivals and picked yours. Your reputation is up.',
        },
        {
          title: 'You won a design award',
          body: 'The judges praised it as simple, sturdy and fairly priced. Your reputation is up.',
        },
      ]),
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
    cooldown: 8,
    weight: (s) => (selling(s) ? 2 : 0),
    create: (s) => {
      // The cut differs by telling, so the order is drawn: the harshest is not always last.
      const telling = shuffledVariant(s, 'competitorCut', [
        {
          cut: 0.15,
          title: 'A rival just undercut you',
          who: 'A bigger brand launched a similar product and is selling it 15% below your price.',
        },
        {
          cut: 0.1,
          title: 'A cheap copy hit the shelves',
          who: 'A supermarket put its own-brand copy on sale at 10% below your price.',
        },
        {
          cut: 0.2,
          title: 'A rival is clearing stock',
          who: 'Your nearest rival is dumping old stock at 20% below your price.',
        },
      ]);
      const newPrice = Math.max(5, Math.round(s.ops.price * (1 - telling.cut)));
      // Holding costs custom in proportion to the cut: 15% below you loses a fifth of buyers.
      const appeal = 1 - telling.cut * (4 / 3);
      return {
        title: telling.title,
        body: `${telling.who} Matching them means dropping to £${newPrice}.`,
        character: 'rival',
        tone: 'bad',
        tier: 'modal',
        choices: [
          {
            id: 'match',
            label: `Match at £${newPrice}`,
            detail: 'Keep your sales, lose margin on every unit.',
          },
          {
            id: 'hold',
            label: 'Hold your price',
            detail: `Keep your margin; about ${pct(1 - appeal)} fewer people buy for 3 months.`,
          },
        ],
        data: { newPrice, appeal },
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
          appealMult: e.data.appeal ?? 0.8,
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
    // Comes back soon: a fault you live with keeps costing you.
    cooldown: 2,
    weight: (s) =>
      isLaunched(s) && !s.ops.defectFixed && s.world.defect > 0.04
        ? s.world.defect > 0.08
          ? 4
          : 1.5
        : 0,
    create: (s) => {
      const share = Math.round(s.world.defect * 100);
      return {
        ...variant(s, 'defectFound', [
          {
            title: 'Customers say it breaks',
            body: `About ${share}% of units are coming back broken. Refunds are eating your margin and reviews are slipping.`,
          },
          {
            title: 'The returns keep coming',
            body: `Still about ${share}% of units come back broken, and the one-star reviews are piling up.`,
          },
          {
            title: 'Reviewers have noticed the faults',
            body: `A review site now warns buyers that about ${share}% break. Every month you wait costs you customers.`,
          },
        ]),
        character: 'factory',
        tone: 'bad',
        tier: 'modal',
        choices: [
          {
            id: 'fix',
            label: 'Fix the design (£5,000)',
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
        moveCash(s, 'development', -cost);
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
    cooldown: 6,
    // Only shipments that cross a border: small batches and moulded parts are made at home.
    weight: (s) => (customsExposedOrders(s).length > 0 ? 1.2 : 0),
    create: (s) => ({
      ...variant(s, 'customsDelay', [
        {
          title: 'Shipment held at customs',
          body: 'Paperwork problems. Your factory order will arrive a month late.',
        },
        {
          title: 'Your shipment missed its slot',
          body: 'The haulier overbooked and your pallets were bumped. Your factory order will arrive a month late.',
        },
        {
          title: 'Strike at the port',
          body: 'Dock workers walked out for a week. Your factory order will arrive a month late.',
        },
      ]),
      character: 'factory',
      tone: 'bad',
      tier: 'inbox',
      choices: info(),
      data: {},
      luck: 'unlucky',
    }),
    onCreate: (s) => {
      delayCustomsOrders(s);
    },
  },
  {
    kind: 'warehouseLeak',
    // A warehouse full of stock keeps getting damaged: a cost of over-ordering.
    cooldown: 3,
    weight: (s) => (s.ops.stock >= 400 ? 1 : 0),
    create: (s) => {
      const lost = Math.round(s.ops.stock * 0.08);
      return {
        ...variant(s, 'warehouseLeak', [
          {
            title: 'Warehouse roof leaked',
            body: `${num(lost)} units were ruined. Insurance doesn't cover it.`,
          },
          {
            title: 'A forklift hit your pallets',
            body: `${num(lost)} units were crushed. The warehouse says it was within their terms.`,
          },
          {
            title: 'Damp got into the warehouse',
            body: `${num(lost)} units have mouldy boxes and cannot be sold.`,
          },
        ]),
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
    weight: (s) => (s.prototype.status === 'done' && evidence(s) >= ANGEL_EVIDENCE ? 1 : 0),
    create: (s) => {
      const traction = s.ops.cumulativeSold >= 300;
      const amount = traction ? ANGEL_TRACTION_AMOUNT : ANGEL_AMOUNT;
      const preMoney = Math.round((200_000 + s.stats.revenue * 3) / 10_000) * 10_000;
      const share = amount / (preMoney + amount);
      const plan = planCheckpoints(s);
      const targets =
        plan.length > 0
          ? ` She expects you to grow fast. She wants ${describeTargets(plan)}, each the average of the last three months. Miss one and she will insist on a ${gbp(ANGEL_AD_FLOOR)} monthly ad budget for ${ANGEL_FLOOR_MONTHS} months; miss again and she takes ${pct(ANGEL_PENALTY_POINTS)} of the company from your share each time.`
          : '';
      const planData: Record<string, number> = {};
      plan.forEach((c, i) => {
        planData[`checkpoint${i}Month`] = c.month;
        planData[`checkpoint${i}Target`] = c.target;
      });
      return {
        title: 'An angel investor wants in',
        body: `Marta Voss has backed three hardware startups. She'll invest ${gbp(amount)} for ${Math.round(share * 100)}% of the company, valuing it at ${gbp(preMoney + amount)}.${targets}`,
        character: 'marta',
        tone: 'offer',
        tier: 'modal',
        choices: [
          { id: 'accept', label: 'Take the money', detail: `Give up ${Math.round(share * 100)}%.` },
          {
            id: 'decline',
            label: 'Not now',
            detail: `Keep ${Math.round(s.ownership * 100)}%. She may not ask again.`,
          },
        ],
        data: { amount, share, checkpoints: plan.length, ...planData },
        luck: null,
      };
    },
    apply: (s, e, choice) => {
      if (choice !== 'accept') return;
      const amount = e.data.amount ?? 0;
      moveCash(s, 'investment', amount);
      s.ledger.funding += amount;
      s.ownership *= 1 - (e.data.share ?? 0);
      s.stats.investorTaken = true;
      // The targets she stated in the offer, so the player gets exactly what they read.
      const plan = Array.from({ length: e.data.checkpoints ?? 0 }, (_, i) => ({
        month: e.data[`checkpoint${i}Month`] ?? 0,
        target: e.data[`checkpoint${i}Target`] ?? 0,
      }));
      startTargets(s, plan, { invested: amount, stake: e.data.share ?? 0 });
      addFeed(s, `Marta invested ${gbp(amount)}.`, 'good');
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
  const seen = s.eventHistory[def.kind];
  s.eventHistory[def.kind] = { lastMonth: event.month, count: (seen?.count ?? 0) + 1 };
  def.onCreate?.(s, event);
  if (event.choices.length > 0 || event.tier === 'modal') s.inbox.push(event);
  addFeed(s, event.title, event.tone);
  return event;
}

/** Roll the month's dice: at most one random event. */
export function drawEvent(s: GameState, rng: Rng): GameEvent | null {
  if (rng() > 0.42) return null;
  const def = weightedPick(rng, DECK, (d) =>
    (d.once && s.offersMade.includes(d.kind)) || coolingDown(s, d) ? 0 : d.weight(s),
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
