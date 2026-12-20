import { MotionConfig } from 'motion/react';
import { useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { scheduledBills } from '../engine/bills';
import { chooseMaterial } from '../engine/design';
import { familyForecastInput, familyForecastNote } from '../engine/family';
import { forecastCash, outOfCashMonth } from '../engine/forecast';
import {
  blockingEvents,
  buyResearch,
  endMonth,
  newGame,
  placeOrder,
  respond,
  runway,
  setAdBudget,
  setPrice,
  startCrowdfunding,
  STARTING_CASH,
} from '../engine/game';
import { chooseMethod } from '../engine/manufacturing';
import { mentorTip } from '../engine/mentor';
import { PRODUCTS, productById } from '../engine/products';
import { CASH_WARNING } from '../engine/skipAhead';
import type { GameState, LaunchResult, MonthReport } from '../engine/state';
import { CashBreakdown, CashSummary } from './cashBreakdown';
import { CashChart, SalesChart } from './charts';
import { Collapsible } from './collapsible';
import { ComingUp } from './comingUp';
import { gbp, months } from './format';
import { FundingModal } from './funding';
import { DesignModal, SpecSheet } from './design';
import { MethodModal } from './manufacturing';
import { CrowdfundModal, EventModal, OrderModal, ResultReveal } from './modals';
import { Playback, Toasts, VISIBLE_TOASTS, type ToastItem } from './overlays';
import {
  AdsPanel,
  FeedPanel,
  KnowledgePanel,
  MentorCard,
  Pipeline,
  PricePanel,
  WarehousePanel,
} from './panels';
import { MonthProgress, OwnershipHeadline } from './score';
import { EndScreen, StartScreen } from './screens';
import { StockStat } from './stock';
import { NextTaxStat, TaxCalendar } from './tax';
import { AnimatedNumber } from './widgets';
import { SkipControls } from './autopilot';
import { eventToast, fitToasts, researchToast, skipToasts } from './skipToasts';
import type { Update } from './update';

function readSetup(): { seed: number; productId: string } {
  const params = new URLSearchParams(window.location.search);
  const seed = Number(params.get('seed'));
  const product = params.get('product');
  return {
    seed:
      Number.isFinite(seed) && seed > 0 ? Math.floor(seed) : Math.floor(Math.random() * 99999) + 1,
    productId: PRODUCTS.some((p) => p.id === product) ? (product ?? 'sprig') : 'sprig',
  };
}

export function App() {
  const [setup, setSetup] = useState(readSetup);
  const [game, setGame] = useState<GameState | null>(null);
  // Counts screen changes: a game started or replayed, or a return to the start screen. Each
  // one lands at the top of the page, not where the last screen was scrolled to. Months played
  // and modals leave it alone, so they keep the scroll. `Game` scrolls up for the end screen.
  const [screen, setScreen] = useState(0);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);
  const start = (productId: string, seed: number) => {
    setScreen((n) => n + 1);
    setSetup({ productId, seed });
    const url = new URL(window.location.href);
    url.searchParams.set('seed', String(seed));
    url.searchParams.set('product', productId);
    window.history.replaceState(null, '', url);
    setGame(newGame(productId, seed));
  };
  return (
    <MotionConfig reducedMotion="user">
      {game ? (
        <Game
          key={`${game.seed}-${game.productId}-${game.history.length === 0 ? 'new' : 'run'}`}
          game={game}
          update={(fn) => {
            setGame((g) => (g ? fn(g) : g));
          }}
          replace={setGame}
          onReplay={() => {
            start(game.productId, game.seed);
          }}
          onNew={() => {
            setScreen((n) => n + 1);
            setGame(null);
          }}
        />
      ) : (
        <StartScreen initialSeed={setup.seed} initialProduct={setup.productId} onStart={start} />
      )}
    </MotionConfig>
  );
}

const gbpFormat = (n: number) => gbp(n);

function Game({
  game,
  update,
  replace,
  onReplay,
  onNew,
}: {
  game: GameState;
  update: Update;
  replace: (g: GameState) => void;
  onReplay: () => void;
  onNew: () => void;
}) {
  const [modal, setModal] = useState<
    'order' | 'crowdfund' | 'design' | 'method' | 'funding' | null
  >(null);
  const [playback, setPlayback] = useState<{ report: MonthReport; next: GameState } | null>(null);
  const [reveal, setReveal] = useState<LaunchResult | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(1);
  // A skip's notifications wait for its last month's playback, so its summary stays on top.
  const pendingSkip = useRef<ToastItem[]>([]);
  const product = productById(game.productId);

  const deferredGame = useDeferredValue(game);
  const bills = useMemo(() => scheduledBills(deferredGame), [deferredGame]);
  const fan = useMemo(
    () =>
      forecastCash(
        deferredGame.ops,
        deferredGame.knowledge,
        deferredGame.seed,
        12,
        140,
        bills,
        deferredGame.investor?.adFloor ?? null,
        familyForecastInput(deferredGame),
      ),
    [deferredGame, bills],
  );

  const blocking = blockingEvents(game);
  const busy = playback !== null || reveal !== null;
  const activeEvent = !busy && modal === null ? blocking[0] : undefined;
  const outMonth = outOfCashMonth(fan);
  // Known bills can empty the account sooner than the average burn suggests.
  const runwayMonths = Math.min(
    runway(game),
    outMonth === null ? Infinity : Math.max(0, outMonth - game.ops.month),
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const finishPlayback = useCallback(() => {
    if (!playback) return;
    const { report, next } = playback;
    const items: ToastItem[] = [];
    for (const e of report.events) {
      if (e.tier !== 'modal') items.push(eventToast(e, toastId.current++));
    }
    for (const r of report.research) {
      const t = researchToast(r, toastId.current++);
      if (t) items.push(t);
    }
    const [summary, ...earlier] = pendingSkip.current;
    pendingSkip.current = [];
    const ordered = summary ? [summary, ...items, ...earlier] : items;
    // A month's news replaces the last month's: no notification outlives the month end after it.
    setToasts(fitToasts(ordered, VISIBLE_TOASTS, () => toastId.current++));
    if (report.launch) setReveal(report.launch);
    replace(next);
    setPlayback(null);
  }, [playback, replace]);

  const ended = game.status !== 'playing' && !busy;
  // The end screen is a new screen too: it opens at its top, not where the dashboard was scrolled.
  useLayoutEffect(() => {
    if (ended) window.scrollTo(0, 0);
  }, [ended]);

  // The sticky sidebar sits under the top bar, whose height changes with the window's width.
  const topbar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = topbar.current;
    if (!el) return;
    const set = () => {
      document.documentElement.style.setProperty('--topbar-h', `${el.offsetHeight}px`);
    };
    set();
    const observer = new ResizeObserver(set);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [ended]);

  if (ended) {
    return <EndScreen state={game} onReplay={onReplay} onNew={onNew} />;
  }

  return (
    <>
      <header className="topbar" ref={topbar}>
        <div className="brand">
          <span className="brand-name">
            RUNWAY <small>· Level 1</small>
          </span>
          <span className="brand-sub">
            {product.name} · Month {game.ops.month} · Seed {game.seed}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Cash</span>
          <span className={`stat-value ${game.ops.cash < CASH_WARNING ? 'warn' : ''}`}>
            <AnimatedNumber value={game.ops.cash} format={gbpFormat} />
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Runway</span>
          <span
            className={`stat-value ${runwayMonths < 3 ? 'warn pulse' : runwayMonths < 4 ? 'warn' : ''}`}
          >
            {months(runwayMonths)}
          </span>
        </div>
        <StockStat state={game} />
        <NextTaxStat state={game} />
        <MonthProgress month={game.ops.month} />
        <div className="end-month">
          <SkipControls
            state={game}
            busy={busy}
            update={update}
            onSkipped={(r) => {
              const nextId = () => toastId.current++;
              const last = r.reports.at(-1);
              if (last) {
                pendingSkip.current = skipToasts(r, nextId);
                setPlayback({ report: last, next: r.state });
              } else {
                setToasts((t) =>
                  fitToasts([...skipToasts(r, nextId), ...t], VISIBLE_TOASTS, nextId),
                );
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary btn-big"
            disabled={busy || blocking.length > 0}
            title={blocking.length > 0 ? 'Answer the open decision first' : undefined}
            onClick={() => {
              const result = endMonth(game);
              setPlayback({ report: result.report, next: result.state });
            }}
          >
            End month →
          </button>
        </div>
        <OwnershipHeadline state={game} />
      </header>

      <div className="layout">
        <div className="sidebar">
          <ComingUp state={game} />
          <Pipeline
            state={game}
            update={update}
            onOrder={() => {
              setModal('order');
            }}
            onCrowdfund={() => {
              setModal('crowdfund');
            }}
            onDesign={() => {
              setModal('design');
            }}
            onMethod={() => {
              setModal('method');
            }}
            onFunding={() => {
              setModal('funding');
            }}
          />
          <SpecSheet
            state={game}
            onOpen={() => {
              setModal('design');
            }}
            onMethod={() => {
              setModal('method');
            }}
          />
          <MentorCard tip={mentorTip(game)} />
        </div>
        <main className="main">
          {/* One slot per card, in reading order; styles.css places the slots on a grid. */}
          <div className="dash">
            <div className="slot slot-cash">
              <section className="card" aria-label="Cash forecast">
                <div className="card-head">
                  <h2>Cash: where it's been, where it might go</h2>
                  <span className="hint">
                    Shaded: likely futures with your current plan. Red arrows: bills you know are
                    coming
                  </span>
                </div>
                <CashChart
                  history={game.history}
                  startCash={STARTING_CASH}
                  currentMonth={game.ops.month}
                  currentCash={game.ops.cash}
                  fan={fan}
                  bills={bills}
                  outOfCashMonth={outMonth}
                  maxMonths={24}
                />
                {familyForecastNote(game) && (
                  <span className="hint">{familyForecastNote(game)}</span>
                )}
                <TaxCalendar state={game} />
                <Collapsible
                  storageKey="cash-breakdown"
                  label="Last month's cash, line by line"
                  summary={
                    game.cashbook.months.length > 0 ? <CashSummary state={game} /> : undefined
                  }
                >
                  <CashBreakdown state={game} />
                </Collapsible>
              </section>
            </div>
            <div className="slot slot-know">
              <KnowledgePanel
                state={game}
                onResearch={(kind) => {
                  update((g) => buyResearch(g, kind));
                }}
              />
            </div>
            <div className="slot slot-price">
              <PricePanel
                state={game}
                onPrice={(p) => {
                  update((g) => setPrice(g, p));
                }}
              />
            </div>
            <div className="slot slot-ads">
              <AdsPanel
                state={game}
                onAds={(b) => {
                  update((g) => setAdBudget(g, b));
                }}
              />
            </div>
            <div className="slot slot-ware">
              <WarehousePanel state={game} />
            </div>
            <div className="slot slot-sales">
              <section className="card" aria-label="Sales">
                <div className="card-head">
                  <h2>Sales</h2>
                  <span className="hint">
                    Green bars: months in profit, grey: at a loss. Dots: luck (orange bad, green
                    good)
                  </span>
                </div>
                {game.history.some((h) => h.unitsSold > 0) ? (
                  <SalesChart history={game.history} />
                ) : (
                  <span className="hint">Nothing sold yet.</span>
                )}
              </section>
            </div>
            <div className="slot slot-news">
              <FeedPanel feed={game.feed} />
            </div>
          </div>
        </main>
      </div>

      {modal === 'order' && (
        <OrderModal
          state={game}
          onClose={() => {
            setModal(null);
          }}
          onOrder={(qty) => {
            update((g) => placeOrder(g, qty));
            setModal(null);
          }}
        />
      )}
      {modal === 'design' && (
        <DesignModal
          state={game}
          onClose={() => {
            setModal(null);
          }}
          onChoose={(material) => {
            update((g) => chooseMaterial(g, material));
            setModal(null);
          }}
        />
      )}
      {modal === 'method' && (
        <MethodModal
          state={game}
          onClose={() => {
            setModal(null);
          }}
          onChoose={(method) => {
            update((g) => chooseMethod(g, method));
            setModal(null);
          }}
        />
      )}
      {modal === 'funding' && (
        <FundingModal
          state={game}
          update={update}
          onClose={() => {
            setModal(null);
          }}
          onCrowdfund={() => {
            setModal('crowdfund');
          }}
        />
      )}
      {modal === 'crowdfund' && (
        <CrowdfundModal
          state={game}
          onClose={() => {
            setModal(null);
          }}
          onStart={(goal) => {
            update((g) => startCrowdfunding(g, goal));
            setModal(null);
          }}
        />
      )}
      {activeEvent && (
        <EventModal
          key={activeEvent.id}
          event={activeEvent}
          onChoose={(choice) => {
            update((g) => respond(g, activeEvent.id, choice));
          }}
        />
      )}
      {reveal && (
        <ResultReveal
          result={reveal}
          state={game}
          onClose={() => {
            setReveal(null);
          }}
        />
      )}
      {playback && (
        <Playback report={playback.report} price={game.ops.price} onDone={finishPlayback} />
      )}
      <Toasts items={toasts} onDismiss={dismissToast} />
    </>
  );
}
