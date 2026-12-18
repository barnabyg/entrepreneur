/**
 * A second sales channel, offered once a shop is selling steadily: list on a big online
 * marketplace. Shoppers who never visit your own site find you there, but a share of the
 * buyers you would have had anyway check out there too, and the marketplace keeps a cut of
 * every sale it makes. Worth it when many new shoppers would come and the margin is wide;
 * a drain when most sales come from your ads anyway, because the fee falls on those too, and
 * listing costs cash up front.
 */

import { MAX_MONTHS } from './calendar';
import { expectedDemand, MARKETPLACE_FEE, REST_OF_RUN } from './economics';
import { raiseEvent, type EventDef } from './events';
import { gbp, pct } from './format';
import { recentSales } from './growth';
import { believedFacts, range90 } from './knowledge';
import { stream } from './rng';
import type { MonthContext } from './systems';
import { postLaunchOfferDue, sellingSteadily, type OfferWindow } from './postLaunchOffer';
import { moveCash } from './cashflow';
import { addFeed, type GameState } from './state';
import { unitEconomics } from './unitEconomics';

export const MARKETPLACE_NAME = 'Bazaarly';
/** Extra customers who find you without ads, from shoppers on the marketplace. */
export const MARKETPLACE_REACH = 0.4;
/** Share of all online sales that go through the marketplace once you are listed. */
export const MARKETPLACE_SHARE = 0.5;
/** Paid on signing: product photos, barcodes, and the first stock sent to its warehouse. */
export const MARKETPLACE_SETUP = 5_000;
/** The marketplace is curated: it only invites shops with reviews at least this good. */
export const MARKETPLACE_MIN_RATING = 4.4;
const WINDOW: OfferWindow = {
  kind: 'marketplaceOffer',
  namespace: 'marketplace',
  afterLaunch: 3,
  firstMonth: 10,
  lastMonth: 28,
  chance: 0.3,
  sureMonth: 17,
};

export interface MarketplaceOutlook {
  /** Customers a month who find you without ads now, on the player's estimates. */
  organic: number;
  /** Extra sales a month from marketplace shoppers, on the same estimates. */
  extraUnits: number;
  /** Online sales a month once listed, the new shoppers included. */
  webUnits: number;
  /** Profit per online sale today, before any marketplace fee: the price panel's margin. */
  margin: number;
  /** The fee on one sale made through the marketplace, after returns. */
  feePerSale: number;
  /** Extra margin a month from the new shoppers, middle estimate and 90% range: it scales with
   * the market size estimate, so it is as uncertain as that is. */
  extraMargin: number;
  extraMarginLow: number;
  extraMarginHigh: number;
  /** Fees a month on every sale that goes through the marketplace, new and old. */
  fees: number;
  /** Extra margin less fees, middle estimate. */
  net: number;
  /** Months of `net` to earn back the setup cost, or Infinity if it never does. */
  paybackMonths: number;
  monthsLeft: number;
}

/** What listing looks like on the player's own estimates, at today's price and ads. */
export function marketplaceOutlook(s: GameState): MarketplaceOutlook {
  const demand = expectedDemand(s.ops, believedFacts(s.knowledge));
  const unit = unitEconomics(s);
  const extraUnits = demand.organic * MARKETPLACE_REACH;
  const webUnits = demand.web + extraUnits;
  const feePerSale = (unit.price - unit.returns) * MARKETPLACE_FEE;
  const extraMargin = extraUnits * unit.margin;
  // The range scales the margin by the market estimate's spread; a loss per unit makes the
  // larger market the worse case, so order the ends.
  const ends = range90({
    median: extraMargin,
    sigma: s.knowledge.market.sigma,
    source: s.knowledge.market.source,
  });
  const extraMarginLow = Math.min(...ends);
  const extraMarginHigh = Math.max(...ends);
  const fees = webUnits * MARKETPLACE_SHARE * feePerSale;
  return {
    organic: demand.organic,
    extraUnits,
    webUnits,
    margin: unit.margin,
    feePerSale,
    extraMargin,
    extraMarginLow,
    extraMarginHigh,
    fees,
    net: extraMargin - fees,
    paybackMonths: extraMargin > fees ? MARKETPLACE_SETUP / (extraMargin - fees) : Infinity,
    monthsLeft: Math.max(0, MAX_MONTHS - s.ops.month + 1),
  };
}

export const MARKETPLACE_OFFER: EventDef = {
  kind: 'marketplaceOffer',
  weight: () => 0,
  create: (s) => {
    const o = marketplaceOutlook(s);
    return {
      title: `Sell on ${MARKETPLACE_NAME}?`,
      body: `${MARKETPLACE_NAME}, the big online marketplace, only invites shops with reviews of ${MARKETPLACE_MIN_RATING.toFixed(1)} stars or more, and yours are ${s.ops.reputation.toFixed(1)}. Its shoppers would bring about ${pct(MARKETPLACE_REACH)} more people who find you without ads. But about ${pct(MARKETPLACE_SHARE)} of all your online buyers would then check out there instead of on your own site, and ${MARKETPLACE_NAME} keeps ${pct(MARKETPLACE_FEE)} of the price of every sale it makes. Getting listed costs ${gbp(MARKETPLACE_SETUP)} up front for photos, barcodes and the first stock sent to its warehouse. Once your buyers expect to find you there, you stay to the end of the run.`,
      character: 'marketplace',
      tone: 'offer',
      tier: 'modal',
      choices: [
        {
          id: 'accept',
          label: `List on ${MARKETPLACE_NAME} for good (${gbp(MARKETPLACE_SETUP)})`,
          detail:
            o.margin > 0
              ? `On your estimates: about ${gbp(o.extraMargin)} a month more margin, ${gbp(o.fees)} a month in fees.`
              : `At your current margin more sales lose money, and fees would be about ${gbp(o.fees)} a month.`,
        },
        {
          id: 'decline',
          label: 'Stay on your own site',
          detail: `Keep the full margin on every sale. ${MARKETPLACE_NAME} will not ask again.`,
        },
      ],
      data: {
        organic: o.organic,
        extraUnits: o.extraUnits,
        webUnits: o.webUnits,
        margin: o.margin,
        feePerSale: o.feePerSale,
        extraMargin: o.extraMargin,
        extraMarginLow: o.extraMarginLow,
        extraMarginHigh: o.extraMarginHigh,
        fees: o.fees,
        net: o.net,
        paybackMonths: o.paybackMonths,
        setup: MARKETPLACE_SETUP,
        monthsLeft: o.monthsLeft,
        reach: MARKETPLACE_REACH,
        share: MARKETPLACE_SHARE,
        feeRate: MARKETPLACE_FEE,
        recentSales: recentSales(s),
      },
      luck: null,
    };
  },
  apply: (s, _e, choice) => {
    if (choice !== 'accept') return;
    if (s.ops.cash < MARKETPLACE_SETUP) {
      addFeed(s, `Not enough cash to list on ${MARKETPLACE_NAME}.`, 'bad');
      return;
    }
    moveCash(s, 'marketplace', -MARKETPLACE_SETUP);
    s.growth.marketplaceMonth = s.ops.month;
    s.ops.marketplaceShare = MARKETPLACE_SHARE;
    s.ops.modifiers.push({
      label: `Listed on ${MARKETPLACE_NAME}`,
      organicMult: 1 + MARKETPLACE_REACH,
      appealMult: 1,
      monthsLeft: REST_OF_RUN,
    });
    addFeed(
      s,
      `Listed on ${MARKETPLACE_NAME}: it keeps ${pct(MARKETPLACE_FEE)} of each sale.`,
      'good',
    );
  },
};

/** Month step (after events): a steady, well-reviewed shop gets one invitation to list. */
export function stepMarketplace(s: GameState, ctx: MonthContext): void {
  if (s.ops.reputation < MARKETPLACE_MIN_RATING) return;
  if (!sellingSteadily(s, ctx) || !postLaunchOfferDue(s, ctx, WINDOW)) return;
  s.offersMade.push('marketplaceOffer');
  ctx.events.push(
    raiseEvent(s, MARKETPLACE_OFFER, stream(s.seed, 'marketplace', 'event', ctx.month)),
  );
}
