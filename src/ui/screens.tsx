import { motion } from 'motion/react';
import { useState } from 'react';
import { MAX_MONTHS, STARTING_CASH } from '../engine/game';
import { analyse } from '../engine/postmortem';
import { PRODUCTS, productById } from '../engine/products';
import type { GameState } from '../engine/state';
import { CashChart } from './charts';
import { DesignTruthCard } from './designTruth';
import { HunchCost } from './hunch';
import { SCORE_RULE, ScoreReveal } from './score';
import { gbp, formatFact, num, ordinal } from './format';
import { ProductArt } from './widgets';

export function StartScreen({
  initialSeed,
  initialProduct,
  onStart,
}: {
  initialSeed: number;
  initialProduct: string;
  onStart: (productId: string, seed: number) => void;
}) {
  const [productId, setProductId] = useState(initialProduct);
  const [seed, setSeed] = useState(initialSeed);
  return (
    <div className="night">
      <main className="night-main">
        <motion.div
          className="hero"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        >
          <span className="kicker" style={{ fontSize: 16, letterSpacing: 2 }}>
            RUNWAY · PROTOTYPE
          </span>
          <h1>Start a company. Try not to run out of money.</h1>
          <p>
            You have {gbp(STARTING_CASH)} of savings, a day job and an idea. The savings won't cover
            a factory order, so you'll need to fund it. Research, build, order, launch. The market
            is real but hidden, and luck matters. To win, reach the end of month {MAX_MONTHS} with
            cash in the bank and your year 2 profit tax paid.
          </p>
          <p className="score-rule">
            <strong>How you score.</strong> {SCORE_RULE}
          </p>
        </motion.div>

        <section aria-label="Levels" className="level-strip">
          <div className="level active">
            <strong>Level 1 · Consumer product</strong>
            <span>Make a physical product and sell it.</span>
          </div>
          <div className="level">
            <strong>Level 2 · Software</strong>
            <span>Coming soon: not built yet</span>
          </div>
          <div className="level">
            <strong>Level 3 · Business to business</strong>
            <span>Coming soon: not built yet</span>
          </div>
          <div className="level">
            <strong>Level 4 · Services</strong>
            <span>Coming soon: not built yet</span>
          </div>
        </section>

        <section
          aria-label="Choose your product"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <h2 style={{ fontSize: 24 }}>Choose your idea</h2>
          <div className="product-grid">
            {PRODUCTS.map((p, i) => (
              <motion.button
                key={p.id}
                type="button"
                className={`product-card ${p.id === productId ? 'selected' : ''}`}
                aria-pressed={p.id === productId}
                onClick={() => {
                  setProductId(p.id);
                }}
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 + i * 0.1 }}
              >
                <span style={{ color: p.id === productId ? p.colour : '#FDBA74' }}>
                  <ProductArt id={p.id} size={64} />
                </span>
                <h3 style={{ fontSize: 22 }}>{p.name}</h3>
                <p>{p.tagline}</p>
                <HunchCost product={p} />
              </motion.button>
            ))}
          </div>
        </section>

        <section className="seed-row" aria-label="World seed">
          <label htmlFor="seed" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 13, color: '#B5B0A5' }}>World seed</span>
            <input
              id="seed"
              inputMode="numeric"
              value={seed}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, ''));
                setSeed(Number.isFinite(n) ? n : 0);
              }}
            />
          </label>
          <p
            style={{
              flex: '1 1 300px',
              margin: 0,
              fontSize: 14,
              lineHeight: 1.55,
              color: 'var(--night-text)',
            }}
          >
            The seed fixes the hidden market and the luck. Share it, and a friend plays the same
            world, so you can compare decisions, not dice rolls.
          </p>
          <button
            type="button"
            className="btn btn-ghost-light"
            onClick={() => {
              setSeed(Math.floor(Math.random() * 99999) + 1);
            }}
          >
            New seed
          </button>
          <button
            type="button"
            className="btn btn-primary btn-big"
            onClick={() => {
              onStart(productId, seed);
            }}
          >
            Start
          </button>
        </section>
      </main>
    </div>
  );
}

export function EndScreen({
  state,
  onReplay,
  onNew,
}: {
  state: GameState;
  onReplay: () => void;
  onNew: () => void;
}) {
  const pm = analyse(state);
  const product = productById(state.productId);
  const won = state.status === 'won';
  return (
    <div className="night">
      <main className="night-main">
        <motion.div className="hero" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <span className="kicker">
            MONTH {state.history.length} ·{' '}
            {won ? 'LEVEL COMPLETE' : `${product.name.toUpperCase()} HAS CLOSED`}
          </span>
          <h1 style={{ fontSize: 'clamp(32px, 5vw, 48px)' }}>{pm.headline}</h1>
        </motion.div>

        {won && <ScoreReveal state={state} />}
        {won && (
          <div className="level next-level">
            <strong>Next: Level 2 · Software</strong>
            <span>
              Coming soon: it isn't built yet. Replay this world to beat your score, or try another
              idea.
            </span>
          </div>
        )}

        <div className="stat-tiles">
          <div className="tile">
            <span>Units sold</span>
            <span>{num(state.stats.unitsSold)}</span>
          </div>
          <div className="tile">
            <span>Revenue</span>
            <span>{gbp(state.stats.revenue)}</span>
          </div>
          <div className="tile">
            <span>Cash at the end</span>
            <span>{gbp(state.ops.cash)}</span>
          </div>
          {!won && (
            <div className="tile">
              <span>You own</span>
              <span>{Math.round(state.ownership * 100)}%</span>
            </div>
          )}
        </div>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 style={{ fontSize: 24 }}>Luck or decisions?</h2>
          <div className="seed-row">
            <div style={{ flex: '1 1 340px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="gauge" aria-hidden="true">
                {pm.luckAverage !== null && (
                  <motion.div
                    className="gauge-marker"
                    initial={{ left: '50%' }}
                    animate={{ left: `${pm.luckAverage * 100}%` }}
                    transition={{ delay: 0.4, duration: 1.2, ease: 'easeOut' }}
                  />
                )}
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 12,
                  color: '#B5B0A5',
                }}
              >
                <span>Very unlucky</span>
                <span>Average</span>
                <span>Very lucky</span>
              </div>
            </div>
            <p style={{ flex: '1 1 340px', margin: 0, fontSize: 16, lineHeight: 1.55 }}>
              Your sales luck: <strong>{pm.luckLabel.toLowerCase()}</strong>
              {pm.luckAverage !== null
                ? ` (average ${ordinal(pm.luckAverage * 100)} percentile)`
                : ''}
              . {pm.verdict}
            </p>
          </div>
        </section>

        {pm.lessons.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2 style={{ fontSize: 24 }}>{won ? 'What could have gone better' : 'What sank it'}</h2>
            <div className="lesson-grid">
              {pm.lessons.map((l, i) => (
                <motion.article
                  key={l.title}
                  className="lesson"
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.6 + i * 0.15 }}
                >
                  <span className="big">{l.big}</span>
                  <h3>{l.title}</h3>
                  <p>{l.body}</p>
                  <span className="take">Lesson: {l.lesson}</span>
                </motion.article>
              ))}
            </div>
          </section>
        )}

        <section className="card" style={{ color: 'var(--ink)' }}>
          <div className="card-head">
            <h2>The hidden market, revealed</h2>
            <span className="hint">Dot: the truth. Bar: what you believed at the end.</span>
          </div>
          {pm.truth.map((t) => {
            const lo = Math.min(t.low, t.truth) * 0.8;
            const hi = Math.max(t.high, t.truth) * 1.2;
            const pos = (v: number) =>
              ((Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * 100;
            return (
              <div key={t.fact} className="truth-row">
                <span>{t.label}</span>
                <div className="track" style={{ overflow: 'visible' }} aria-hidden="true">
                  <div
                    className={`band ${t.inRange ? 'solid' : 'guess'}`}
                    style={{
                      left: `${pos(t.low)}%`,
                      width: `${pos(t.high) - pos(t.low)}%`,
                      opacity: 0.5,
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: -3,
                      left: `calc(${pos(t.truth)}% - 9px)`,
                      width: 18,
                      height: 18,
                      borderRadius: '50%',
                      background: '#1A1D21',
                      border: '3px solid #fff',
                    }}
                  />
                </div>
                <span>
                  <strong>{formatFact(t.fact, t.truth)}</strong>{' '}
                  <span className="hint">
                    (you: {formatFact(t.fact, t.low)}–{formatFact(t.fact, t.high)})
                  </span>
                </span>
              </div>
            );
          })}
        </section>

        <DesignTruthCard state={state} />

        <section className="card" style={{ color: 'var(--ink)' }}>
          <h2>Your cash, month by month</h2>
          <CashChart
            history={state.history}
            startCash={STARTING_CASH}
            currentMonth={state.ops.month}
            currentCash={state.ops.cash}
            fan={[]}
            nowLabel="End"
            maxMonths={60}
          />
        </section>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <button type="button" className="btn btn-primary btn-big" onClick={onReplay}>
            Replay this world (seed {state.seed})
          </button>
          <button type="button" className="btn btn-ghost-light btn-big" onClick={onNew}>
            New game
          </button>
          <span
            style={{
              marginLeft: 'auto',
              maxWidth: 380,
              fontSize: 13,
              lineHeight: 1.5,
              color: '#B5B0A5',
            }}
          >
            In real life, about 1 in 5 new US businesses close within their first year (US Bureau of
            Labor Statistics).
          </span>
        </div>
      </main>
    </div>
  );
}
