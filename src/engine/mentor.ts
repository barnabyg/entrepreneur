/** Dev, the mentor: one short, situational tip at a time. */

import { fundingTip } from './funding';
import { PROTOTYPE_COST, runway } from './game';
import { leadTime, manufacturingTip } from './manufacturing';
import { taxTip } from './tax';
import { isLaunched, type GameState } from './state';
import { unitEconomics } from './unitEconomics';

export function mentorTip(s: GameState): string {
  const lastSold = s.history[s.history.length - 1]?.unitsSold ?? 0;
  const margin = unitEconomics(s).margin;

  if (isLaunched(s) && runway(s) < 3) {
    return 'Under three months of runway. Cut spending or raise money now: investors can smell desperation.';
  }
  const tax = taxTip(s);
  if (tax) return tax;
  const early = fundingTip(s, PROTOTYPE_COST);
  if (early) return early;
  if (s.prototype.status === 'none') {
    if (s.knowledge.market.sigma > 0.3) {
      return 'Ideas are cheap. £500 of desk research tells you if enough people could ever want this.';
    }
    if (s.design.material === null) {
      return 'Decide what it is made of first. The material sets your costs, your breakage and what people will pay.';
    }
    return "You can't sell what doesn't exist. A prototype takes two months, so start soon.";
  }
  if (s.prototype.status === 'building') {
    return 'While the prototype is built, find out what people would pay. A survey is cheap next to a factory order.';
  }
  if (!isLaunched(s) && s.ops.orders.length === 0) {
    if (s.knowledge.cac.sigma > 0.3) {
      return 'Your ad-cost estimate is a guess. A £1,500 test campaign is cheap compared with a factory order.';
    }
    return manufacturingTip(s) ?? 'Time to order. Order for the likely case, not the best case.';
  }
  if (!isLaunched(s)) {
    return 'Stock is on its way. Set your launch price and ad budget before it lands.';
  }
  if (s.ops.price > s.knowledge.wtp.median * 1.12) {
    return "You're priced well above what most people say they'll pay. That's a choice: make sure it's deliberate.";
  }
  if (lastSold > 0 && s.ops.stock > lastSold * 6 && s.ops.orders.length === 0) {
    return 'That is a lot of stock for your sales rate. Every unit costs storage and ties up cash.';
  }
  if (s.ops.adBudget > 0 && s.knowledge.cac.median > margin) {
    return 'Your ads probably cost more per customer than you make per sale. Volume will not fix that.';
  }
  if (s.ops.stock < lastSold * 1.5 && s.ops.orders.length === 0) {
    const lead = leadTime(s);
    return `You'll run out of stock soon, and an order takes ${lead === 1 ? 'a month' : `${lead} months`}. Plan the next batch.`;
  }
  return 'Steady. Watch the cash line, not the sales line.';
}
