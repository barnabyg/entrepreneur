import { motion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { forecastSellingMonth } from '../engine/forecast';
import { CROWDFUND_PAYOUT, crowdfundChance } from '../engine/crowdfunding';
import { ACKNOWLEDGE } from '../engine/events';
import { canOrder, estimatedUnitCost, orderQuote, RESEARCH } from '../engine/game';
import { chosenMethod, leadTime, orderSizes } from '../engine/manufacturing';
import type { Knowledge } from '../engine/knowledge';
import { percentile } from '../engine/rng';
import type { GameEvent, GameState, LaunchResult } from '../engine/state';
import { shareAtLeast } from './chartMath';
import { CHARACTERS } from './characters';
import { Distribution } from './charts';
import { gbp, luckPhrase, luckWord, num, ordinal, pct } from './format';
import { MomentDetail } from './moments';
import { Avatar, ChanceGauge } from './widgets';

// Dialogs can open over other dialogs (a pitch over the funding routes): Escape closes only the
// one on top, the last to open.
const escapeStack: (() => void)[] = [];

export function Modal({
  label,
  narrow,
  onClose,
  children,
}: {
  label: string;
  narrow?: boolean;
  /** Pass for dialogs that can be put off ("Not yet", "Cancel"): Escape then closes them.
   *  Leave it out for decisions the player must make, such as event pop-ups. */
  onClose?: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!onClose) return;
    const close = onClose;
    escapeStack.push(close);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || escapeStack.at(-1) !== close) return;
      e.preventDefault();
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      escapeStack.splice(escapeStack.lastIndexOf(close), 1);
    };
  }, [onClose]);
  return (
    <div className="overlay">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`modal ${narrow ? 'narrow' : ''}`}
        // Fade only. The dialog sits in its final place from the first frame, so a click
        // made while it opens lands on the control under the pointer. A slide or scale
        // moved every button by up to 40 px for about half a second (longer when the tab
        // is in the background and animation frames are throttled), so a quick first
        // click on an order size missed it.
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.15, ease: 'easeOut' }}
      >
        {children}
      </motion.div>
    </div>
  );
}

// ---------- Launch decision: factory order ----------

export function OrderModal({
  state,
  onOrder,
  onClose,
}: {
  state: GameState;
  onOrder: (qty: number) => void;
  onClose: () => void;
}) {
  const sizes = orderSizes(state);
  const lead = leadTime(state);
  const [qty, setQty] = useState<number>(sizes[1] ?? sizes[0] ?? 0);
  // The maker's firm quote is what you pay; your own estimate is shown beside it.
  const quote = orderQuote(state, qty);
  // The sales forecast stays on what the player believes the unit cost is.
  const estimate = estimatedUnitCost(state, qty);
  const gap = quote.unitCost - estimate;
  const block = canOrder(state, qty);
  const fc = useMemo(
    () => forecastSellingMonth(state.ops, state.knowledge, state.seed, qty, estimate, 400),
    [state.ops, state.knowledge, state.seed, qty, estimate],
  );
  // Preview: what the forecast would look like if every untested estimate were researched.
  const untested = useMemo(
    () => (['wtp', 'market', 'cac'] as const).filter((f) => state.knowledge[f].sigma > 0.3),
    [state.knowledge],
  );
  const preview = useMemo(() => {
    if (untested.length === 0) return null;
    const k: Knowledge = structuredClone(state.knowledge);
    for (const f of untested) k[f] = { ...k[f], sigma: 0.12 };
    return forecastSellingMonth(state.ops, k, state.seed, qty, estimate, 400);
  }, [state.ops, state.knowledge, state.seed, qty, estimate, untested]);
  const p5 = percentile(fc.samples, 0.05);
  const p50 = percentile(fc.samples, 0.5);
  const p95 = percentile(fc.samples, 0.95);
  const chance = shareAtLeast(fc.samples, fc.breakEven);
  const monthsOfStock = p50 > 0 ? qty / p50 : Infinity;
  const firstOrder = state.stats.unitsOrdered === 0;

  return (
    <Modal label="Plan a factory order" onClose={onClose}>
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="kicker">{firstOrder ? 'LAUNCH DECISION' : 'REORDER'}</span>
          <h1>How many do you make?</h1>
          <span style={{ color: 'var(--night-text)', maxWidth: 560 }}>
            Bigger orders are cheaper per unit, but every unsold unit is cash stuck in a warehouse.{' '}
            {chosenMethod(state)?.name ?? 'The maker'}: stock arrives in{' '}
            {lead === 1 ? '1 month' : `${lead} months`}; you pay half now and half on delivery.
          </span>
        </div>
      </div>
      <div className="modal-body">
        <div className="pill-row" role="group" aria-label="Order size">
          {sizes.map((size) => (
            <button
              key={size}
              type="button"
              className={`btn ${size === qty ? 'btn-dark' : ''}`}
              aria-pressed={size === qty}
              onClick={() => {
                setQty(size);
              }}
            >
              {num(size)} at £{orderQuote(state, size).unitCost.toFixed(2)}
            </button>
          ))}
        </div>
        <div className="row">
          <section
            style={{
              flex: '3 1 420px',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <h2 style={{ fontSize: 18 }}>
              {firstOrder
                ? 'Units you might sell in your first month on sale'
                : 'Units you might sell in a month with this batch in stock'}
            </h2>
            <Distribution
              series={[
                { samples: fc.samples, colour: '#C2410C', label: 'With what you know now' },
                ...(preview
                  ? [
                      {
                        samples: preview.samples,
                        colour: '#0F766E',
                        label: 'If you researched first (preview)',
                        dashed: true,
                      },
                    ]
                  : []),
              ]}
              breakEven={fc.breakEven}
            />
            <div className="legend">
              <span style={{ ['--c' as string]: '#C2410C' }}>With what you know now</span>
              {preview && (
                <span style={{ ['--c' as string]: '#0F766E' }}>
                  If you researched first (shape only: research also moves the middle)
                </span>
              )}
            </div>
          </section>
          <section style={{ flex: '2 1 280px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className={`panel-soft ${chance >= 0.7 ? 'good' : 'bad'}`}>
              <span className="label">9 in 10 outcomes</span>
              <span style={{ fontFamily: 'var(--display)', fontSize: 22, fontWeight: 700 }}>
                {num(p5)}–{num(p95)} units
              </span>
              <span>
                {pct(chance)} chance the month covers its running costs. Middle estimate {num(p50)}{' '}
                a month, so this order lasts about{' '}
                {Number.isFinite(monthsOfStock) ? `${monthsOfStock.toFixed(1)} months` : 'forever'}.
              </span>
            </div>
            <div className="panel-soft dark">
              <span className="label" style={{ color: 'var(--night-text)' }}>
                The maker&apos;s quote
              </span>
              <span>
                {num(qty)} × £{quote.unitCost.toFixed(2)} = <strong>{gbp(quote.total)}</strong>
              </span>
              <span style={{ color: 'var(--night-text)' }}>
                {gbp(quote.deposit)} now, {gbp(quote.balance)} on delivery. You have{' '}
                {gbp(state.ops.cash)}.
              </span>
              <span style={{ color: 'var(--night-text)' }}>
                You estimated £{estimate.toFixed(2)} a unit
                {Math.abs(gap) < 0.005
                  ? ', spot on.'
                  : `, so the quote is £${Math.abs(gap).toFixed(2)} a unit ${gap > 0 ? 'more' : 'less'} (${gbp(Math.abs(gap) * qty)} on this order).`}
              </span>
            </div>
            {untested.length > 0 && (
              <div className="panel-soft bad">
                <span className="label">Still guessing</span>
                <span>
                  {untested
                    .map(
                      (f) =>
                        ({
                          wtp: 'what people will pay',
                          market: 'market size',
                          cac: 'what an ad customer costs',
                        })[f],
                    )
                    .join(', ')}
                  . Cheap research could narrow this a lot:{' '}
                  {untested
                    .map(
                      (f) =>
                        ({ wtp: RESEARCH.survey, market: RESEARCH.desk, cac: RESEARCH.testAds })[f],
                    )
                    .map((d) => `${d.label} ${gbp(d.cost)}`)
                    .join(', ')}
                  .
                </span>
              </div>
            )}
          </section>
        </div>
        {block !== null && (
          <span className="block-reason" role="status">
            {block}
          </span>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-big" onClick={onClose}>
            Not yet
          </button>
          <button
            type="button"
            className="btn btn-primary btn-big"
            disabled={block !== null}
            title={block ?? undefined}
            onClick={() => {
              onOrder(qty);
            }}
          >
            Order {num(qty)} units · pay {gbp(quote.deposit)} now
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Crowdfunding ----------

export function CrowdfundModal({
  state,
  onStart,
  onClose,
}: {
  state: GameState;
  onStart: (goal: number) => void;
  onClose: () => void;
}) {
  const goals = [150, 300, 600];
  const [goal, setGoal] = useState(300);
  const chances = goals.map((g) => crowdfundChance(state, g));
  const chance = crowdfundChance(state, goal);
  return (
    <Modal label="Crowdfunding campaign" narrow onClose={onClose}>
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="kicker">CROWDFUNDING</span>
          <h1>Sell it before you make it</h1>
          <span style={{ color: 'var(--night-text)' }}>
            Backers pay {gbp(state.ops.price)} now and get theirs from your first batch. Hit the
            goal and you keep the money (minus 8%). Miss it and you get nothing, but you still learn
            a lot about demand.
          </span>
        </div>
        <ChanceGauge chance={chance} caption="chance of hitting the goal" />
      </div>
      <div className="modal-body">
        <div className="choices">
          {goals.map((g, i) => (
            <button
              key={g}
              type="button"
              className={`choice ${g === goal ? 'selected' : ''}`}
              aria-pressed={g === goal}
              onClick={() => {
                setGoal(g);
              }}
            >
              <strong>Goal: {g} backers</strong>
              <span>Raises {gbp(g * state.ops.price * CROWDFUND_PAYOUT)} if it works.</span>
              <span>{pct(chances[i] ?? 0)} chance on your estimates</span>
            </button>
          ))}
        </div>
        <span className="hint">
          Costs £1,000 to set up. Results at the end of the month. The odds come from your own
          estimates of market size and price, at today's price of {gbp(state.ops.price)}, plus the
          campaign's luck: research makes them more trustworthy.
        </span>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-big" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary btn-big"
            onClick={() => {
              onStart(goal);
            }}
          >
            Launch campaign · {pct(chance)} chance
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Events that need an answer ----------

export function EventModal({
  event,
  onChoose,
}: {
  event: GameEvent;
  onChoose: (choiceId: string) => void;
}) {
  const who = CHARACTERS[event.character];
  // A moment has no choices: the player just acknowledges it.
  const moment = event.choices.length === 0;
  const kicker =
    event.character === 'tax'
      ? 'TAX OFFICE'
      : event.tone === 'offer'
        ? 'AN OFFER'
        : event.luck === 'unlucky'
          ? 'BAD LUCK'
          : moment
            ? event.tone === 'good'
              ? 'GOOD NEWS'
              : 'NEWS'
            : 'DECISION';
  return (
    <Modal label={event.title} narrow>
      <div className="modal-head" style={{ alignItems: 'center', justifyContent: 'flex-start' }}>
        <Avatar id={event.character} size={64} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="kicker">{kicker}</span>
          <h1 style={{ fontSize: 30 }}>{event.title}</h1>
          <span style={{ color: 'var(--night-text)', fontSize: 14 }}>
            {who.name} · {who.role}
          </span>
        </div>
      </div>
      <div className="modal-body">
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.6 }}>{event.body}</p>
        <MomentDetail event={event} />
        <div className="choices">
          {moment && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onChoose(ACKNOWLEDGE);
              }}
            >
              Continue
            </button>
          )}
          {event.choices.map((c) => (
            <button
              key={c.id}
              type="button"
              className="choice"
              onClick={() => {
                onChoose(c.id);
              }}
            >
              <strong>{c.label}</strong>
              <span>{c.detail}</span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

// ---------- Launch result reveal ----------

export function ResultReveal({
  result,
  state,
  onClose,
}: {
  result: LaunchResult;
  state: GameState;
  onClose: () => void;
}) {
  const sigmas = state.stats.firstOrder?.sigmas;
  const checks = sigmas
    ? [
        // What you knew when you placed the first order: the bet, not the launch.
        { ok: sigmas.wtp <= 0.3, text: 'Price tested before your first order' },
        { ok: sigmas.cac <= 0.3, text: 'Ad costs tested before your first order' },
        { ok: sigmas.market <= 0.3, text: 'Market size checked before your first order' },
      ]
    : [];
  const brokeEven = result.actual >= result.breakEven;
  const luck = result.luck;
  const badgeColour = luck < 0.35 ? '#FDBA74' : luck > 0.65 ? '#6EE7B7' : '#E9E5DA';
  return (
    <Modal label="Launch results">
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="kicker">LAUNCH RESULTS · MONTH {state.stats.launchMonth}</span>
          <motion.h1
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.3, type: 'spring', stiffness: 200 }}
          >
            {num(result.actual)} units sold
          </motion.h1>
          <span style={{ color: 'var(--night-text)' }}>
            {brokeEven
              ? 'Your first month on sale covered its running costs.'
              : `Short of the ${num(result.breakEven)} needed to cover the month's running costs.`}
          </span>
        </div>
        <motion.div
          className="luck-badge"
          style={{ background: badgeColour }}
          initial={{ rotate: -8, scale: 0 }}
          animate={{ rotate: 0, scale: 1 }}
          transition={{ delay: 0.8, type: 'spring', stiffness: 260, damping: 14 }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.6 }}>YOUR LUCK</span>
          <span style={{ fontFamily: 'var(--display)', fontSize: 24, fontWeight: 700 }}>
            {luckWord(luck)}
          </span>
          <span style={{ fontSize: 13 }}>{luckPhrase(luck)}</span>
        </motion.div>
      </div>
      <div className="modal-body">
        <div className="row">
          <section
            style={{
              flex: '3 1 420px',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <h2 style={{ fontSize: 18 }}>Where you landed in your forecast</h2>
            <Distribution
              series={[{ samples: result.samples, colour: '#0F766E', label: 'Your forecast' }]}
              breakEven={result.breakEven}
              shadeBelow={result.actual}
              markers={[
                { value: result.actual, label: `You: ${num(result.actual)}`, colour: '#C2410C' },
              ]}
            />
            <span className="hint">
              Shaded: outcomes that would have been worse than yours. With the true market and
              average luck you would have sold about <strong>{num(result.expectedTrue)}</strong>.
            </span>
          </section>
          <section style={{ flex: '2 1 280px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="panel-soft good">
              <span className="label">Your decisions</span>
              {checks.map((c) => (
                <span key={c.text}>
                  {c.ok ? '✓' : '✗'} {c.text}
                </span>
              ))}
            </div>
            <div className="panel-soft bad">
              <span className="label">The dice</span>
              <span>
                Sales luck: {luckWord(luck).toLowerCase()} ({ordinal(luck * 100)} percentile).
              </span>
              <span>
                Knowledge gap: your forecast's middle was {num(percentile(result.samples, 0.5))};
                the real market's was {num(result.expectedTrue)}.
              </span>
            </div>
          </section>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: '14px 16px',
            borderRadius: 12,
            background: 'var(--sand)',
          }}
        >
          <Avatar id="dev" size={44} />
          <span style={{ fontSize: 15, lineHeight: 1.5 }}>
            <strong>Dev:</strong>{' '}
            {luck < 0.35
              ? '"Bad roll. Judge the plan, not the result: what would you do differently with the same information?"'
              : luck > 0.65
                ? '"Lucky month. Enjoy it, but don\'t plan as if it will happen again."'
                : '"A fair roll. This is roughly what your plan deserved."'}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-primary btn-big" onClick={onClose}>
            Back to work
          </button>
        </div>
      </div>
    </Modal>
  );
}
