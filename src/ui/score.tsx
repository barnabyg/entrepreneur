import { animate } from 'motion';
import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { MAX_MONTHS } from '../engine/game';
import {
  companyValue,
  founderScore,
  netAssets,
  PROFIT_MULTIPLE,
  trailingProfit,
} from '../engine/score';
import type { GameState } from '../engine/state';
import { eur, prefersReducedMotion } from './format';

/** Top-bar progress towards the end of month 36, with year marks. */
export function MonthProgress({ month }: { month: number }) {
  const done = Math.min(MAX_MONTHS, Math.max(0, month - 1));
  const left = MAX_MONTHS - done;
  return (
    <div
      className="stat month-progress"
      title={`Win: reach the end of month ${MAX_MONTHS} without running out of cash`}
    >
      <span className="stat-label">
        Month {Math.min(month, MAX_MONTHS)} of {MAX_MONTHS} · {left} to go
      </span>
      <div
        className="month-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={MAX_MONTHS}
        aria-valuenow={done}
        aria-label={`${done} of ${MAX_MONTHS} months played`}
      >
        <div className="month-fill" style={{ width: `${(done / MAX_MONTHS) * 100}%` }} />
        {[12, 24].map((m) => (
          <span key={m} className="month-mark" style={{ left: `${(m / MAX_MONTHS) * 100}%` }} />
        ))}
      </div>
    </div>
  );
}

/** A number that counts up from zero after a delay; shows the final value at once under reduced motion. */
function CountUp({ value, delay }: { value: number; delay: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || prefersReducedMotion()) return;
    node.textContent = eur(0);
    const controls = animate(0, value, {
      delay,
      duration: 1.6,
      ease: 'easeOut',
      onUpdate: (v) => {
        node.textContent = eur(v);
      },
    });
    return () => {
      controls.stop();
    };
  }, [value, delay]);
  return <span ref={ref}>{eur(value)}</span>;
}

/** The win reveal: what the company is worth, how much of it is yours, and who owns the rest. */
export function ScoreReveal({ state }: { state: GameState }) {
  const value = companyValue(state);
  const score = founderScore(state);
  const profit = trailingProfit(state);
  const assets = netAssets(state);
  const ownPct = Math.round(state.ownership * 100);
  const basis =
    PROFIT_MULTIPLE * profit >= assets && profit > 0
      ? `${PROFIT_MULTIPLE}× the last twelve months' operating profit of ${eur(profit)}.`
      : `Valued at its net assets: cash, stock and money owed to you, less loans.`;
  return (
    <section className="score-reveal" aria-label="Your score">
      <div className="score-figures">
        <div>
          <span className="score-label">The company is worth</span>
          <span className="score-value">
            <CountUp value={value} delay={0.3} />
          </span>
          <span className="score-note">{basis}</span>
        </div>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 2, duration: 0.5 }}
        >
          <span className="score-label">Your share · your score</span>
          <span className="score-value score-mine">
            <CountUp value={score} delay={2.1} />
          </span>
          <span className="score-note">
            {ownPct === 100
              ? 'You kept the whole company.'
              : `You own ${ownPct}%. Investors and backers own the rest.`}
          </span>
        </motion.div>
      </div>
      <div className="ownership-bar" aria-hidden="true">
        <motion.div
          className="ownership-you"
          initial={{ width: '0%' }}
          animate={{ width: `${state.ownership * 100}%` }}
          transition={{ delay: 1.6, duration: 1, ease: 'easeOut' }}
        >
          <span>You {ownPct}%</span>
        </motion.div>
        {ownPct < 100 && (
          <div className="ownership-others">
            <span>Others {100 - ownPct}%</span>
          </div>
        )}
      </div>
    </section>
  );
}
