/** End-of-run analysis: separates bad luck from bad decisions. */

import { gbp, num } from './format';
import { declinedFundingLessons } from './declinedFunding';
import { designLessons } from './designTruth';
import { angelLessons } from './angel';
import { familyLessons } from './family';
import { fundingLessons } from './funding';
import { investorLessons } from './investorTargets';
import { taxHeadline, taxLessons } from './tax';
import { range90 } from './knowledge';
import { founderScore, payout, preferenceNote, trailingProfit } from './score';
import { FACT_LABELS, productById, type FactId } from './products';
import type { GameState } from './state';

export interface Lesson {
  big: string;
  title: string;
  body: string;
  lesson: string;
  severity: number;
}

export interface TruthRow {
  fact: FactId;
  label: string;
  truth: number;
  low: number;
  high: number;
  source: string;
  inRange: boolean;
}

export interface PostMortem {
  headline: string;
  luckAverage: number | null;
  luckLabel: string;
  verdict: string;
  lessons: Lesson[];
  truth: TruthRow[];
}

/** One set of luck bands, shared by the label and the verdict so they never disagree. */
export type LuckBand = 'none' | 'unlucky' | 'bitUnlucky' | 'average' | 'bitLucky' | 'lucky';

export function luckBand(p: number | null): LuckBand {
  if (p === null) return 'none';
  if (p < 0.3) return 'unlucky';
  if (p < 0.45) return 'bitUnlucky';
  if (p <= 0.55) return 'average';
  if (p <= 0.7) return 'bitLucky';
  return 'lucky';
}

const LUCK_LABELS: Record<LuckBand, string> = {
  none: 'No sales yet',
  unlucky: 'Unlucky',
  bitUnlucky: 'A bit unlucky',
  average: 'About average',
  bitLucky: 'A bit lucky',
  lucky: 'Lucky',
};

export function luckLabel(p: number | null): string {
  return LUCK_LABELS[luckBand(p)];
}

function luckVerdict(band: LuckBand, won: boolean): string {
  if (band === 'none') return 'Luck never came into it: you never got to sell.';
  if (won) {
    return band === 'bitLucky' || band === 'lucky'
      ? 'Good decisions, and the dice were kind too.'
      : 'You earned this one: your luck was no better than average.';
  }
  if (band === 'unlucky') {
    return 'Bad luck played a real part. Check the lessons for what you could control.';
  }
  if (band === 'bitUnlucky') return 'A little unlucky, but the decisions mattered more.';
  return "Your luck was average or better. The dice didn't sink you. The plan did.";
}

/** Every lesson the run teaches, most important first. `analyse` shows the top three. */
/** A won run where Marta's money came back to her first, so the founder's stake was worth less
 * than its share of the value. */
function preferenceLessons(s: GameState): Lesson[] {
  const note = preferenceNote(s);
  if (s.status !== 'won' || !note) return [];
  const p = payout(s);
  return [
    {
      big: gbp(p.investor),
      title: 'repaid to Marta before you',
      body: note,
      lesson:
        'Investor money has to earn more than it costs. Unspent, it goes back to the investor.',
      severity: 20_000 + p.investor * 0.2,
    },
  ];
}

export function findLessons(s: GameState): Lesson[] {
  const avgPrice = s.stats.unitsSold > 0 ? s.stats.priceUnits / s.stats.unitsSold : s.ops.price;
  const avgUnitCost = s.ops.stock > 0 ? s.ops.stockValue / s.ops.stock : s.world.unitCost;
  const stockValue = s.ops.stockValue;
  const owed = s.ops.receivables.reduce((n, r) => n + r.amount, 0);
  const debt = s.ops.loans.filter((l) => l.personalGuarantee).reduce((n, l) => n + l.balance, 0);

  const lessons: Lesson[] = [];

  if (s.stats.unitsOrdered > 0 && s.ops.stock >= 0.4 * s.stats.unitsOrdered && stockValue > 8000) {
    lessons.push({
      big: num(s.ops.stock),
      title: 'units still in the warehouse',
      body: `You ordered ${num(s.stats.unitsOrdered)} and sold ${num(s.stats.unitsSold)}. The rest is ${gbp(stockValue)} of cash you can't spend.`,
      lesson: 'Order for the likely case. Reorder when it sells.',
      severity: stockValue,
    });
  }

  const first = s.stats.firstOrder;
  if (first && first.qty >= 2500) {
    const guessed = (['cac', 'market', 'wtp'] as const).filter((f) => first.sigmas[f] > 0.3);
    const fact = guessed[0];
    if (fact) {
      lessons.push({
        big: num(first.qty),
        title: 'units ordered on a guess',
        body: `When you placed your first order, your estimate of "${FACT_LABELS[fact].toLowerCase()}" had never been tested.`,
        lesson: 'Cheap research before expensive commitments.',
        severity: 7000 + first.qty,
      });
    }
  }

  if (s.stats.unitsSold > 50) {
    const ratio = avgPrice / s.world.wtp;
    if (ratio > 1.15) {
      lessons.push({
        big: gbp(avgPrice),
        title: 'average price: too high',
        body: `Most people would only pay about ${gbp(s.world.wtp)}. Every pound above that cost you sales.`,
        lesson: 'Test prices before you set them.',
        severity: 5000 * ratio,
      });
    } else if (ratio < 0.75) {
      lessons.push({
        big: gbp(s.world.wtp - avgPrice),
        title: 'left on the table per sale',
        body: `You averaged ${gbp(avgPrice)} when most people would have paid about ${gbp(s.world.wtp)}.`,
        lesson: 'Small margins compound. A survey shows what people will pay.',
        severity: (s.world.wtp - avgPrice) * s.stats.unitsSold * 0.5,
      });
    }
  }

  if (s.stats.adSpend > 3000 && s.stats.adBuyers > 0) {
    const costPer = s.stats.adSpend / s.stats.adBuyers;
    const margin = avgPrice - avgUnitCost - s.ops.shippingPerUnit;
    if (costPer > margin) {
      lessons.push({
        big: gbp(costPer),
        title: 'paid for each customer from ads',
        body: `Each sale only earned about ${gbp(margin)} after product and shipping. Ads lost money on every customer, ${gbp(s.stats.adSpend)} in all.`,
        lesson: 'Know what a customer costs before you scale your ads.',
        severity: s.stats.adSpend,
      });
    }
  }

  if (s.status === 'lost' && owed > 0) {
    lessons.push({
      big: gbp(owed),
      title: 'owed by the retailer when you closed',
      body: 'Retailers pay 60 days after delivery. That money arrived too late to save you.',
      lesson: "A sale isn't cash until it's in the bank.",
      severity: owed * 1.5,
    });
  }

  if (s.status === 'lost' && debt > 0) {
    lessons.push({
      big: gbp(debt),
      title: 'still owed to the bank, personally',
      body: "You guaranteed the loan yourself, so closing the company doesn't clear it.",
      lesson: 'Debt suits businesses that already have steady cash coming in.',
      severity: debt,
    });
  }

  if (s.stats.defectIgnored) {
    lessons.push({
      big: `${Math.round(s.world.defect * 100)}%`,
      title: 'of units came back broken',
      body: 'You chose not to fix the design. Refunds and bad reviews followed every month.',
      lesson: 'Quality problems compound. Fix them early.',
      severity: 6000,
    });
  }

  if (s.world.market < 75_000 && s.knowledge.market.sigma > 0.3) {
    lessons.push({
      big: num(s.world.market),
      title: 'potential customers: a small market',
      body: 'You never checked how many people might buy. £500 of desk research would have shown it.',
      lesson: 'Size the market before you build.',
      severity: 9000,
    });
  }

  if (s.status === 'lost' && s.stats.launchMonth === null) {
    lessons.push({
      big: `${s.history.length} months`,
      title: 'without a product to sell',
      body: 'The money ran out before a single customer could buy.',
      lesson: 'Get something in front of customers sooner.',
      severity: 20000,
    });
  }

  lessons.push(...fundingLessons(s));
  lessons.push(...familyLessons(s));
  lessons.push(...angelLessons(s));
  lessons.push(...declinedFundingLessons(s));
  lessons.push(...investorLessons(s));
  lessons.push(...preferenceLessons(s));
  lessons.push(...taxLessons(s));
  lessons.push(...designLessons(s));

  return lessons.sort((a, b) => b.severity - a.severity);
}

export function analyse(s: GameState): PostMortem {
  const product = productById(s.productId);
  const lucks = s.stats.lucks;
  const luckAverage = lucks.length > 0 ? lucks.reduce((a, b) => a + b, 0) / lucks.length : null;
  const stockValue = s.ops.stockValue;
  const owed = s.ops.receivables.reduce((n, r) => n + r.amount, 0);
  const lessons = findLessons(s);

  const taxLine = taxHeadline(s);
  let headline: string;
  if (s.status === 'won') {
    headline =
      trailingProfit(s) > 0
        ? `Three years on, the ${product.name} is a real business. Your share is worth ${gbp(founderScore(s))}.`
        : `Three years on and still standing, but the ${product.name} is not yet making a profit.`;
  } else if (taxLine) {
    headline = taxLine;
  } else if (stockValue > 10_000) {
    headline = `You ran out of cash with ${gbp(stockValue)} of stock in the warehouse.`;
  } else if (owed > 2_000) {
    headline = 'You ran out of cash while the retailer still owed you money.';
  } else {
    headline = 'You ran out of cash.';
  }

  const band = luckBand(luckAverage);
  const label = LUCK_LABELS[band];
  const verdict = luckVerdict(band, s.status === 'won');

  const truth: TruthRow[] = (['wtp', 'market', 'cac', 'unitCost', 'defect'] as const).map(
    (fact) => {
      const [low, high] = range90(s.knowledge[fact]);
      const t = s.world[fact];
      return {
        fact,
        label: FACT_LABELS[fact],
        truth: t,
        low,
        high,
        source: s.knowledge[fact].source,
        inRange: t >= low && t <= high,
      };
    },
  );

  return { headline, luckAverage, luckLabel: label, verdict, lessons: lessons.slice(0, 3), truth };
}
