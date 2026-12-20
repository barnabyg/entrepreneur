import type { DesignState } from './design';
import type { Cashbook } from './cashflow';
import type { CoreResult, Facts, Ops } from './economics';
import type { FundingState } from './funding';
import type { GrowthState } from './growth';
import type { InvestorTargets } from './investorTargets';
import type { Estimate, Knowledge } from './knowledge';
import type { FactId } from './products';
import type { TaxState } from './tax';

export type Status = 'playing' | 'won' | 'lost';
export type Tone = 'good' | 'bad' | 'neutral' | 'offer';
export type CharacterId =
  | 'dev'
  | 'marta'
  | 'bank'
  | 'retail'
  | 'factory'
  | 'press'
  | 'rival'
  | 'grant'
  | 'tax'
  | 'boss'
  | 'family'
  | 'backers'
  | 'marketplace'
  | 'helper';

export interface Choice {
  id: string;
  label: string;
  detail: string;
}

export type EventKind =
  | 'blogger'
  | 'viral'
  | 'competitorCut'
  | 'supplierRise'
  | 'defectFound'
  | 'customsDelay'
  | 'warehouseLeak'
  | 'pressFeature'
  | 'angelOffer'
  | 'bankOffer'
  | 'retailOffer'
  | 'rivalLaunch'
  | 'toolingReady'
  | 'customsHold'
  | 'grantApproved'
  | 'grantRejected'
  | 'taxWarning'
  | 'taxDue'
  | 'taxPlan'
  | 'taxPaid'
  | 'bankRejected'
  | 'vatRegistered'
  | 'upgradeOffer'
  | 'upgradeReady'
  | 'helperOffer'
  | 'marketplaceOffer'
  | 'angelCheckpoint'
  | 'familyRepay'
  | 'angelRejected';

export interface GameEvent {
  id: number;
  kind: EventKind;
  month: number;
  title: string;
  body: string;
  character: CharacterId;
  tone: Tone;
  /** modal: needs an answer now. toast: brief news. inbox: news to read. */
  tier: 'modal' | 'toast' | 'inbox';
  choices: Choice[];
  data: Record<string, number>;
  /** Whether the event came from the dice rather than the player's own progress. */
  luck: 'lucky' | 'unlucky' | null;
}

export interface FeedItem {
  month: number;
  text: string;
  tone: Tone;
}

export interface Ledger {
  research: number;
  prototype: number;
  deposits: number;
  fees: number;
  funding: number;
}

export interface ResearchResult {
  fact: FactId;
  before: Estimate;
  after: Estimate;
}

export interface LaunchResult {
  samples: number[];
  breakEven: number;
  expectedTrue: number;
  actual: number;
  luck: number;
}

export interface MonthReport {
  month: number;
  startCash: number;
  endCash: number;
  core: CoreResult;
  spent: Ledger;
  luck: number | null;
  launch: LaunchResult | null;
  research: ResearchResult[];
  events: GameEvent[];
  notes: FeedItem[];
}

export interface HistoryPoint {
  month: number;
  cash: number;
  revenue: number;
  operatingProfit: number;
  /** Cash change from running the business, excluding one-offs like stock and research. */
  recurringCashFlow: number;
  /** Units sold online plus in shops: `unitsWeb + unitsRetail`. Backers' units are not sales. */
  unitsSold: number;
  /** Units sold on the player's own web shop. */
  unitsWeb: number;
  /** Units sold through shops, at the wholesale price. */
  unitsRetail: number;
  stock: number;
  luck: number | null;
}

export type ResearchKind = 'desk' | 'survey' | 'testAds';

export interface Stats {
  firstOrder: { month: number; qty: number; sigmas: Record<FactId, number> } | null;
  unitsOrdered: number;
  adSpend: number;
  adBuyers: number;
  unitsSold: number;
  revenue: number;
  priceUnits: number;
  defectIgnored: boolean;
  loanTaken: boolean;
  investorTaken: boolean;
  launchMonth: number | null;
  lucks: number[];
  researchSpend: number;
}

export interface GameState {
  seed: number;
  productId: string;
  /** Hidden truth for this run. Never shown to the player until the end. */
  world: Facts;
  knowledge: Knowledge;
  ops: Ops;
  ownership: number;
  status: Status;
  history: HistoryPoint[];
  inbox: GameEvent[];
  feed: FeedItem[];
  ledger: Ledger;
  monthStartCash: number;
  /** Every cash movement by named category, per month. */
  cashbook: Cashbook;
  /** Research under way, and the month at whose end its results land. */
  pendingResearch: { kind: ResearchKind; readyMonth: number }[];
  /** Chosen design. `world` already holds the truth for it. */
  design: DesignState;
  prototype: { status: 'none' | 'building' | 'done'; readyMonth: number; iterating: boolean };
  crowdfunding: {
    status: 'none' | 'running' | 'done';
    goalUnits: number;
    pledgedUnits: number;
    success: boolean;
  };
  /** Offers already made and one-off events already drawn. */
  offersMade: EventKind[];
  /** When each kind of event last came up, and how often: for cooldowns and fresh wording. */
  eventHistory: Partial<Record<EventKind, { lastMonth: number; count: number }>>;
  funding: FundingState;
  /** Marta's growth targets, once her money is in. */
  investor: InvestorTargets | null;
  tax: TaxState;
  /** Post-launch decisions: the upgrade, a hire, auto-reorder. */
  growth: GrowthState;
  stats: Stats;
  lastReport: MonthReport | null;
  nextEventId: number;
}

export function emptyLedger(): Ledger {
  return { research: 0, prototype: 0, deposits: 0, fees: 0, funding: 0 };
}

export function addFeed(state: GameState, text: string, tone: Tone = 'neutral'): void {
  state.feed.unshift({ month: state.ops.month, text, tone });
  if (state.feed.length > 40) state.feed.length = 40;
}

export function isLaunched(state: GameState): boolean {
  return state.stats.launchMonth !== null;
}
