import { useEffect, useId, useRef, type ReactNode } from 'react';
import { stockOutlook, stockRunsShort, type StockOutlook } from '../engine/autoReorder';
import {
  expectedDemand,
  expectedSales,
  type DemandBreakdown,
  type ExpectedSales,
} from '../engine/economics';
import { recentSalesSinceLaunch, type SalesSinceLaunch } from '../engine/growth';
import {
  buildPrototype,
  canBuildPrototype,
  canCrowdfund,
  canResearch,
  PROTOTYPE_COST,
  PROTOTYPE_MONTHS,
  RESEARCH,
  RESEARCH_MONTHS,
  runway,
} from '../engine/game';
import { manufacturingBlock } from '../engine/manufacturing';
import { adFloor } from '../engine/investorTargets';
import { stageMonths } from '../engine/pace';
import { believedFacts, confidence, range90, type Estimate } from '../engine/knowledge';
import { currentStage, STAGES, stagesDone, type StageId } from '../engine/roadmap';
import { FACT_LABELS, productById, type FactId } from '../engine/products';
import type { FeedItem, GameState, ResearchKind } from '../engine/state';
import { factoryCost, unitEconomics, type FactorySource } from '../engine/unitEconomics';
import { MARKETPLACE_NAME } from '../engine/marketplace';
import { PriceStepper } from './price';
import { DesignStage } from './design';
import { ManufacturingStage } from './manufacturing';
import { coverText, endOfMonth, gbp, formatFact, num, poundsPence, stockLines } from './format';
import { PendingApplications } from './businessCase';
import { FundingStage } from './funding';
import { VAT_COLOUR } from './vat';
import { Avatar, ProductArt } from './widgets';
import { Collapsible } from './collapsible';
import type { Update } from './update';

// ---------- Pipeline ----------

/**
 * Months of runway below which the funding routes unfold themselves, so a player who has not
 * reached the Funding stage still sees them before the money runs out.
 */
const FUNDING_OPENS_AT_RUNWAY = 6;

/** The roadmap. Game actions go through `update`; the `on…` callbacks only open dialogs. */
export function Pipeline({
  state,
  onOrder,
  onCrowdfund,
  update,
  onDesign,
  onMethod,
}: {
  state: GameState;
  update: Update;
  onDesign: () => void;
  onMethod: () => void;
  onOrder: () => void;
  onCrowdfund: () => void;
}) {
  const product = productById(state.productId);
  const done = stagesDone(state);
  const current = currentStage(state);
  const proto = state.prototype;
  const launched = done.launch;
  const inTransit = state.ops.orders.length > 0;
  const protoBlock = canBuildPrototype(state);
  const crowdBlock = canCrowdfund(state);
  const fundingUrgent =
    current === 'funding' || (!done.funding && runway(state) < FUNDING_OPENS_AT_RUNWAY);

  // When the stage moves on, bring its step into view inside the sidebar's own scroll, so the
  // next thing to do never waits below the fold. The page itself does not move.
  const currentStep = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const step = currentStep.current;
    const box = step?.closest('.sidebar');
    if (!step || !box || box.scrollHeight <= box.clientHeight) return;
    const s = step.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (s.bottom > b.bottom) box.scrollTop += Math.min(s.bottom - b.bottom + 16, s.top - b.top);
    else if (s.top < b.top) box.scrollTop -= b.top - s.top + 16;
  }, [current]);

  // One entry per stage id: inserting a stage in `STAGES` makes TypeScript ask for it here.
  const stages: Record<StageId, { title: string; body: () => ReactNode }> = {
    idea: { title: 'Idea', body: () => <span className="hint">{product.tagline}</span> },
    research: {
      title: 'Research',
      body: () => (
        <span className="hint">
          {done.research ? 'Some estimates tested.' : 'Narrow your estimates in the market panel.'}
        </span>
      ),
    },
    design: { title: 'Design', body: () => <DesignStage state={state} onOpen={onDesign} /> },
    prototype: {
      title: 'Prototype',
      body: () => {
        if (proto.status === 'done') return <span className="hint">Ready. Factory quote in.</span>;
        if (proto.status === 'building')
          return (
            <span className="hint">
              Ready at the {endOfMonth(proto.readyMonth, state.ops.month)}.
            </span>
          );
        return (
          <button
            type="button"
            className="btn btn-dark btn-small"
            disabled={protoBlock !== null}
            title={protoBlock ?? undefined}
            onClick={() => {
              update(buildPrototype);
            }}
          >
            Build prototype · {gbp(PROTOTYPE_COST)} · {stageMonths(state, PROTOTYPE_MONTHS)} months
          </button>
        );
      },
    },
    funding: {
      title: 'Funding',
      body: () => (
        // Urgent and calm keep separate remembered choices: closing the routes while there was
        // time does not stop them opening when the money starts to run out.
        <Collapsible
          storageKey={`funding-routes:${fundingUrgent ? 'urgent' : 'calm'}`}
          label="Ways to raise money"
          summary={
            state.stats.investorTaken
              ? "Marta's targets are in here."
              : 'Family, grant, bank, crowdfunding; an angel once you are selling.'
          }
          defaultOpen={fundingUrgent}
        >
          <FundingStage state={state} update={update} onCrowdfund={onCrowdfund} />
        </Collapsible>
      ),
    },
    manufacturing: {
      title: 'Manufacturing',
      body: () => <ManufacturingStage state={state} update={update} onOpen={onMethod} />,
    },
    firstBatch: {
      title: 'First batch',
      body: () => {
        if (inTransit && !launched) {
          const o = state.ops.orders[0];
          return (
            <span className="hint">
              {num(o?.qty ?? 0)} units arriving at the{' '}
              {endOfMonth(o?.arrivesMonth ?? state.ops.month, state.ops.month)}.
            </span>
          );
        }
        const first = state.stats.firstOrder;
        if (first)
          return (
            <span className="hint">
              {num(first.qty)} units ordered in month {first.month}.
            </span>
          );
        const orderBlock =
          proto.status !== 'done' ? 'Needs a finished prototype' : manufacturingBlock(state);
        return (
          <>
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={orderBlock !== null}
              title={orderBlock ?? undefined}
              onClick={onOrder}
            >
              Plan a factory order…
            </button>
            {orderBlock && <span className="hint">{orderBlock}.</span>}
          </>
        );
      },
    },
    launch: {
      title: 'Launch',
      body: () =>
        launched ? (
          <span className="hint">On sale since month {state.stats.launchMonth}.</span>
        ) : (
          <span className="hint">Starts when stock arrives.</span>
        ),
    },
    scale: {
      title: 'Scale',
      body: () => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {launched && (
            <button type="button" className="btn btn-small" onClick={onOrder}>
              Reorder stock…
            </button>
          )}
          {state.crowdfunding.status === 'none' && (
            <button
              type="button"
              className="btn btn-small"
              disabled={crowdBlock !== null}
              title={crowdBlock ?? undefined}
              onClick={onCrowdfund}
            >
              Run a crowdfunding campaign…
            </button>
          )}
          {state.crowdfunding.status === 'running' && (
            <span className="hint">Crowdfunding campaign running this month.</span>
          )}
          {state.ops.retailActive && <span className="hint">Selling through Greenhaus Home.</span>}
          {state.ops.marketplaceShare > 0 && (
            <span className="hint">Also selling on {MARKETPLACE_NAME}.</span>
          )}
        </div>
      ),
    },
  };

  return (
    <section className="card" aria-label="Product pipeline">
      <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <span style={{ color: product.colour }}>
          <ProductArt id={product.id} size={52} />
        </span>
        <div>
          <h2>{product.name}</h2>
          <span className="hint">Reputation {state.ops.reputation.toFixed(1)} ★</span>
        </div>
      </div>
      <ol className="pipeline">
        {STAGES.map((id, i) => (
          <li
            key={id}
            ref={id === current ? currentStep : undefined}
            className={`step ${done[id] ? 'done' : ''} ${id === current ? 'current' : ''}`}
          >
            <span className="dot">{done[id] ? '✓' : i + 1}</span>
            <div className="step-body">
              <span className="step-title">
                {stages[id].title}
                {id === 'funding' && <PendingApplications state={state} />}
              </span>
              {stages[id].body()}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------- What you know ----------

const RESEARCH_FOR: Partial<Record<FactId, ResearchKind>> = {
  market: 'desk',
  wtp: 'survey',
  cac: 'testAds',
};

function FactBar({
  fact,
  estimate,
  prior,
  pending,
  now,
  research,
  onResearch,
}: {
  fact: FactId;
  estimate: Estimate;
  prior: { median: number; sigma: number };
  /** Month at whose end results land, while research is under way. */
  pending: number | null;
  /** The current month. */
  now: number;
  research: { kind: ResearchKind; block: string | null; months: number } | null;
  onResearch: (kind: ResearchKind) => void;
}) {
  const [lo, hi] = range90(estimate);
  const axisLo = Math.log(prior.median) - 2.6 * prior.sigma;
  const axisHi = Math.log(prior.median) + 2.6 * prior.sigma;
  const pos = (v: number) =>
    Math.min(100, Math.max(0, ((Math.log(v) - axisLo) / (axisHi - axisLo)) * 100));
  const level = confidence(estimate);
  const levelText = { guess: 'Guess', rough: 'Rough idea', solid: 'Fairly sure' }[level];
  const def = research ? RESEARCH[research.kind] : null;
  const detailId = useId();
  return (
    <div className="fact">
      <div className="fact-top">
        <span>{FACT_LABELS[fact]}</span>
        <span className="fact-range">
          {formatFact(fact, lo)}–{formatFact(fact, hi)}
        </span>
      </div>
      <div className="track" aria-hidden="true">
        <div
          className={`band ${level}`}
          style={{ left: `${pos(lo)}%`, width: `${Math.max(2, pos(hi) - pos(lo))}%` }}
        />
      </div>
      <div className="fact-foot">
        <span className={`tag-${level}`}>
          {levelText} · {estimate.source}
        </span>
        {pending !== null ? (
          <span className="hint">Results at the {endOfMonth(pending, now)}</span>
        ) : (
          def &&
          research &&
          research.block !== 'Already done' && (
            <>
              {/* The visible label names the button; the detail (or why it's blocked) is its
                  description, so screen readers don't announce the tooltip as its name. */}
              <button
                type="button"
                className="btn btn-small"
                disabled={research.block !== null}
                title={research.block ?? def.detail}
                aria-describedby={detailId}
                onClick={() => {
                  onResearch(research.kind);
                }}
              >
                {def.label} · {gbp(def.cost)} ·{' '}
                {research.months === 1 ? '1 month' : `${research.months} months`}
              </button>
              <span id={detailId} className="visually-hidden">
                {research.block ?? def.detail}
              </span>
            </>
          )
        )}
      </div>
    </div>
  );
}

export function KnowledgePanel({
  state,
  onResearch,
}: {
  state: GameState;
  onResearch: (kind: ResearchKind) => void;
}) {
  const product = productById(state.productId);
  return (
    <section className="card" aria-label="What you know about the market">
      <div className="card-head">
        <h2>What you know</h2>
        <span className="hint">Bars show where the truth is, 9 times in 10</span>
      </div>
      {(['wtp', 'market', 'cac', 'unitCost', 'defect'] as const).map((fact) => {
        const kind = RESEARCH_FOR[fact];
        return (
          <FactBar
            key={fact}
            fact={fact}
            estimate={state.knowledge[fact]}
            prior={product.priors[fact]}
            pending={state.pendingResearch.find((p) => p.kind === kind)?.readyMonth ?? null}
            now={state.ops.month}
            research={
              kind
                ? {
                    kind,
                    block: canResearch(state, kind),
                    months: stageMonths(state, RESEARCH_MONTHS),
                  }
                : null
            }
            onResearch={onResearch}
          />
        );
      })}
    </section>
  );
}

// ---------- Price, ads and unit economics ----------

/** The ads slice in the price bar, and the same colour on the ads card. */
const AD_COLOUR = '#C2410C';

/**
 * Expected demand at today's price and ads, and what ads cost per sale and per ad-driven
 * customer. The price bar's ads slice and the Ads card's per-sale figure are the same number.
 */
function adCosts(state: GameState) {
  const { ops, knowledge } = state;
  const facts = believedFacts(knowledge);
  const demand = expectedDemand(ops, facts);
  const units = Math.max(1, demand.web);
  return {
    demand,
    /** Demand capped by the stock that can go out this month, as the month sells it. */
    sales: expectedSales(ops, facts),
    units,
    perSale: ops.adBudget / units,
    perCustomer: demand.adBuyers > 0 ? ops.adBudget / demand.adBuyers : 0,
  };
}

/** The Price card's forecast sentence: demand at this price, and the stock cap once it bites. */
function SalesForecast({
  state,
  demand,
  sales,
}: {
  state: GameState;
  demand: DemandBreakdown;
  sales: ExpectedSales;
}) {
  const shops = state.ops.retailActive;
  const wanted = demand.web + (shops ? demand.retail : 0);
  const sellable = sales.web + (shops ? sales.retail : 0);
  // Before anything is on its way there is no stock to cap by: show demand alone.
  const capped = (state.stats.launchMonth !== null || sales.stock > 0) && sellable < wanted - 0.5;
  if (!capped) {
    return (
      <>
        At this price you expect roughly <strong>{num(demand.web)}</strong> online sales a month
        {shops ? ` plus ${num(demand.retail)} in shops` : ''}, if your estimates are right.
      </>
    );
  }
  return (
    <>
      At this price about <strong>{num(wanted)}</strong> people a month would buy
      {shops ? ' online and in shops' : ' online'}, if your estimates are right.{' '}
      {sales.stock > 0 ? (
        <>
          You have {num(sales.stock)} to sell this month, so expect about{' '}
          <strong>{num(sellable)}</strong> sales.
        </>
      ) : (
        <>You have nothing to sell this month.</>
      )}
    </>
  );
}

/**
 * Why recent online sales differ from the online forecast, when they clearly do. Online only:
 * price and ads drive it, while shop sales also depend on the shop deal.
 */
function recentHint(recent: SalesSinceLaunch, demand: DemandBreakdown): string {
  if (recent.soldOut) return 'You ran out of stock in some of those months.';
  if (demand.web > recent.web * 1.25)
    return 'Online sales are well below the forecast, so your estimates may be optimistic.';
  if (demand.web < recent.web * 0.8)
    return 'Online sales are above the forecast, so your estimates may be cautious.';
  return '';
}

export function PricePanel({
  state,
  onPrice,
}: {
  state: GameState;
  onPrice: (price: number) => void;
}) {
  const { ops } = state;
  const { demand, sales, perSale: adPerSale } = adCosts(state);
  const recent = recentSalesSinceLaunch(state);
  // The same per-unit figures as the business case and the warehouse.
  const unit = unitEconomics(state);
  const parts = [
    ...(unit.vat > 0 ? [{ label: 'VAT', value: unit.vat, colour: VAT_COLOUR }] : []),
    {
      label: `Factory (${FACTORY_SOURCE[unit.factorySource]})`,
      value: unit.factory,
      colour: '#3A3F45',
    },
    { label: 'Shipping & fees', value: unit.shipping, colour: '#6B7280' },
    ...(unit.marketplace > 0
      ? [{ label: 'Marketplace fee', value: unit.marketplace, colour: '#EA580C' }]
      : []),
    ...(unit.returns >= 0.5 ? [{ label: 'Returns', value: unit.returns, colour: '#9CA3AF' }] : []),
    { label: 'Ads ÷ all sales', value: adPerSale, colour: AD_COLOUR },
  ];
  const costs = parts.reduce((a, p) => a + p.value, 0);
  const profit = ops.price - costs;
  const total = Math.max(ops.price, costs);
  return (
    <section className="card" aria-label="Price">
      <div className="card-head">
        <h2>Price</h2>
        <span className="hint">Changes apply to this month</span>
      </div>
      <div className="row" style={{ gap: 24, alignItems: 'center' }}>
        <PriceStepper price={ops.price} onPrice={onPrice} />
        <span className="hint" style={{ flex: '1 1 200px' }}>
          <SalesForecast state={state} demand={demand} sales={sales} />
        </span>
      </div>
      {recent && (
        <span className="hint">
          {recent.months === 1 ? 'Last month' : `Last ${String(recent.months)} months`}: you sold{' '}
          <strong>{num(recent.web)}</strong> a month online
          {ops.retailActive || recent.retail > 0 ? ` and ${num(recent.retail)} in shops` : ''}.{' '}
          {recentHint(recent, demand)}
        </span>
      )}
      <span className="hint">
        Where {gbp(ops.price)} goes, per unit sold online (your estimates)
      </span>
      <div className="split-bar" aria-hidden="true">
        {parts.map((p) => (
          <div key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.colour }}>
            {p.value / total > 0.09 ? gbp(p.value) : ''}
          </div>
        ))}
        {profit > 0 && (
          <div style={{ width: `${(profit / total) * 100}%`, background: '#0F766E' }}>
            {profit / total > 0.09 ? gbp(profit) : ''}
          </div>
        )}
      </div>
      <div className="legend">
        {parts.map((p) => (
          <span key={p.label} style={{ ['--c' as string]: p.colour }}>
            {p.label} {gbp(p.value)}
          </span>
        ))}
        <span style={{ ['--c' as string]: profit > 0 ? '#0F766E' : '#B91C1C' }}>
          {profit > 0 ? `Profit ${gbp(profit)}` : `Loss ${gbp(-profit)}`}
        </span>
      </div>
    </section>
  );
}

export function AdsPanel({ state, onAds }: { state: GameState; onAds: (budget: number) => void }) {
  const { ops } = state;
  const floor = adFloor(state);
  const { units, perSale: adPerSale, perCustomer: adPerCustomer } = adCosts(state);
  return (
    <section className="card" aria-label="Ads">
      <div className="card-head">
        <h2>Ads</h2>
        <span className="hint">Changes apply to this month</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label className="hint" htmlFor="ad-budget">
          Ad budget per month
        </label>
        <span className="big-number" style={{ textAlign: 'left' }}>
          {gbp(ops.adBudget)}
        </span>
        <input
          id="ad-budget"
          type="range"
          min={floor}
          max={10000}
          step={250}
          value={ops.adBudget}
          onChange={(e) => {
            onAds(Number(e.target.value));
          }}
        />
        {floor > 0 && (
          <span className="hint">
            Marta insists on at least {gbp(floor)} a month after a missed target, until the end of
            month {state.investor?.adFloor?.untilMonth}.
          </span>
        )}
      </div>
      <span className="hint">
        {adPerCustomer > 0 ? (
          <>
            Each ad-driven customer costs about <strong>{gbp(adPerCustomer)}</strong>. Spread over
            all {num(units)} expected online sales, including those who find you anyway, ads cost{' '}
            <strong style={{ color: AD_COLOUR }}>{gbp(adPerSale)}</strong> a sale.
          </>
        ) : (
          'With no ad budget, only people who find you anyway will buy.'
        )}
      </span>
    </section>
  );
}

/** Where the bar's factory figure comes from, in a word or two. */
const FACTORY_SOURCE: Record<FactorySource, string> = {
  stock: 'your stock',
  order: 'on order',
  estimate: 'estimate',
};

// ---------- Warehouse and money owed ----------

/** The Warehouse card's line for an empty shelf, or null while there is stock to sell. */
function outOfStockText(o: StockOutlook, now: number): string | null {
  if (!o.outOfStock) return null;
  const next = o.onOrder[0];
  return next
    ? `Out of stock until the next delivery at the ${endOfMonth(next.month, now)}`
    : 'Out of stock, with nothing on order';
}

export function WarehousePanel({ state }: { state: GameState }) {
  const { ops } = state;
  const incoming = ops.orders.reduce((n, o) => n + o.qty, 0);
  const scale =
    [10, 25, 50, 100, 250, 500].find((s) => s * 100 >= ops.stock + ops.owedUnits) ?? 500;
  const full = Math.ceil(ops.stock / scale);
  const owed = Math.ceil(Math.min(ops.owedUnits, ops.stock) / scale);
  const owedTotal = ops.receivables.reduce((n, r) => n + r.amount, 0);
  const avg = factoryCost(state).perUnit;
  const outlook = stockOutlook(state);
  const short = outlook !== null && stockRunsShort(state);
  return (
    <section className="card" aria-label="Warehouse">
      <div className="card-head">
        <h2>Warehouse</h2>
        <span className="hint">Each square is {scale} units</span>
      </div>
      <div className="boxes" role="img" aria-label={`${num(ops.stock)} units in stock`}>
        {Array.from({ length: 100 }, (_, i) => (
          <div key={i} className={`box ${i < owed ? 'owed' : i < full ? 'full' : ''}`} />
        ))}
      </div>
      <div className="row" style={{ gap: 18, fontSize: 14 }}>
        <span>
          <strong>{num(ops.stock)}</strong> in stock
          {ops.stock > 0 ? ` at ${poundsPence(avg)} each (${gbp(ops.stock * avg)} of cash)` : ''}
        </span>
        {outlook && (
          <span title={stockLines(outlook, ops.month).join('\n')}>
            {outOfStockText(outlook, ops.month) ??
              (Number.isFinite(outlook.cover) ? (
                <>
                  Covers{' '}
                  <strong className={short ? 'warn-text' : undefined}>{coverText(outlook)}</strong>{' '}
                  of sales
                  {outlook.stockoutMonth !== null
                    ? `, runs out by the ${endOfMonth(outlook.stockoutMonth, ops.month)}`
                    : ''}
                </>
              ) : (
                'No sales yet to measure cover by'
              ))}
          </span>
        )}
        {ops.owedUnits > 0 && (
          <span style={{ color: '#6D28D9' }}>
            <strong>{num(ops.owedUnits)}</strong> owed to backers
          </span>
        )}
      </div>
      {ops.orders.map((o, i) => (
        <div key={i} className="truck">
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#1A1D21"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M1 6h13v10H1zM14 10h4l3 3v3h-7" />
            <circle cx="5" cy="18" r="2" />
            <circle cx="17" cy="18" r="2" />
          </svg>
          <span>
            {num(o.qty)} units at {poundsPence(o.unitCost)}, arriving at the{' '}
            {endOfMonth(o.arrivesMonth, ops.month)}. Balance due then:{' '}
            <strong>{gbp(o.balanceDue)}</strong>
          </span>
        </div>
      ))}
      {incoming === 0 && ops.stock === 0 && (
        <span className="hint">Nothing in stock or on order.</span>
      )}
      {owedTotal > 0 && (
        <span className="hint">
          Retailers owe you <strong>{gbp(owedTotal)}</strong>, paid 60 days after delivery.
        </span>
      )}
      {ops.loans.map((l) => (
        <span key={l.name} className="hint">
          {l.name}: {gbp(l.monthlyPayment)} a month, last payment at the{' '}
          {endOfMonth(ops.month + l.monthsLeft - 1, ops.month)}.
        </span>
      ))}
    </section>
  );
}

// ---------- Feed and mentor ----------

/** News items shown before "Earlier news": the latest ones, newest first. */
const FEED_LATEST = 4;

function FeedList({ items, offset }: { items: readonly FeedItem[]; offset: number }) {
  return (
    <ul className="feed">
      {items.map((f, i) => (
        <li key={`${f.month}-${offset + i}-${f.text}`} className={f.tone}>
          <span className="m">M{f.month}</span>
          <span>{f.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function FeedPanel({ feed }: { feed: readonly FeedItem[] }) {
  const earlier = feed.slice(FEED_LATEST);
  return (
    <section id="news" tabIndex={-1} className="card" aria-label="News">
      <h2>News</h2>
      <FeedList items={feed.slice(0, FEED_LATEST)} offset={0} />
      {earlier.length > 0 && (
        <Collapsible
          storageKey="news-earlier"
          label="Earlier news"
          summary={`${num(earlier.length)} more`}
        >
          <FeedList items={earlier} offset={FEED_LATEST} />
        </Collapsible>
      )}
    </section>
  );
}

export function MentorCard({ tip }: { tip: string }) {
  return (
    <aside className="mentor" aria-label="Mentor">
      <Avatar id="dev" size={40} />
      <div>
        <strong style={{ fontSize: 14 }}>Dev, your mentor</strong>
        <p>{tip}</p>
      </div>
    </aside>
  );
}
