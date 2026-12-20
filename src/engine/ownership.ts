/**
 * Who owns the company, in words: "You own 71% of your company. Marta has 29%."
 * Shown in the top bar every month and at the top of the end-screen score.
 */
import { capitalise } from './format';
import type { GameState } from './state';

export type HolderId = 'founder' | 'marta' | 'family';

export interface Holder {
  id: HolderId;
  /** As the sentence names them: "You", "Marta", "Your parents". */
  who: string;
  /** Takes "have" rather than "has". */
  plural: boolean;
  /** Exact holding, 0..1. */
  share: number;
  /** Whole percent; the holders' percents add up to 100. */
  percent: number;
}

/** Holders below this are rounding noise, not a stake. */
const NOISE = 0.0005;

/**
 * Everyone with a stake, the founder first, then the rest largest first. Percents are rounded
 * so they always add up to 100 (largest remainder), so the sentence never reads 101%.
 */
export function ownershipBreakdown(s: GameState): Holder[] {
  const founder: Omit<Holder, 'percent'> = {
    id: 'founder',
    who: 'You',
    plural: true,
    share: Math.max(0, s.ownership),
  };
  const others: Omit<Holder, 'percent'>[] = [];
  const marta = s.investor?.stake ?? 0;
  if (marta > NOISE) others.push({ id: 'marta', who: 'Marta', plural: false, share: marta });
  const family = familyHolder(s, marta);
  if (family) others.push(family);
  others.sort((a, b) => b.share - a.share);
  return roundToHundred([founder, ...others]);
}

/**
 * Family as shareholders: whatever the founder and Marta don't hold, since their stake was
 * diluted by anyone who came after them. Only while family money comes as a stake.
 */
function familyHolder(s: GameState, marta: number): Omit<Holder, 'percent'> | null {
  const family = s.funding.family;
  if (!family || family.share <= 0) return null;
  const share = 1 - s.ownership - marta;
  if (share <= NOISE) return null;
  return {
    id: 'family',
    who: capitalise(family.who),
    plural: family.who === 'your parents',
    share,
  };
}

function roundToHundred(holders: Omit<Holder, 'percent'>[]): Holder[] {
  const total = holders.reduce((sum, h) => sum + h.share, 0) || 1;
  const exact = holders.map((h) => (h.share / total) * 100);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const byRemainder = exact
    .map((x, i) => ({ i, r: x - Math.floor(x) }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    floors[i] = (floors[i] ?? 0) + 1;
    left--;
  }
  return holders.map((h, i) => ({ ...h, percent: floors[i] ?? 0 }));
}

/** "Marta has 29%." for one holder other than the founder. */
export function holderSentence(h: Holder): string {
  return `${h.who} ${h.plural ? 'have' : 'has'} ${h.percent}%.`;
}

export interface OwnershipHeadline {
  /** The founder's whole percent. */
  percent: number;
  /** "You own 71% of your company." */
  mine: string;
  /** One sentence per other holder with a visible stake: "Marta has 29%." */
  others: { id: HolderId; text: string }[];
  /** Everything together. */
  text: string;
}

export function ownershipHeadline(s: GameState): OwnershipHeadline {
  const [founder, ...rest] = ownershipBreakdown(s);
  const percent = founder?.percent ?? 0;
  const mine = `You own ${percent}% of your company.`;
  const others = rest
    .filter((h) => h.percent > 0)
    .map((h) => ({ id: h.id, text: holderSentence(h) }));
  return { percent, mine, others, text: [mine, ...others.map((o) => o.text)].join(' ') };
}
