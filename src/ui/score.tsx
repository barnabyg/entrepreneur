import { motion } from 'motion/react';
import { MAX_MONTHS } from '../engine/game';
import {
  companyValue,
  founderScore,
  netAssets,
  PROFIT_MULTIPLE,
  trailingProfit,
} from '../engine/score';
import type { GameState } from '../engine/state';
import { eur } from './format';
import { AnimatedNumber } from './widgets';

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
            <AnimatedNumber value={value} format={eur} from={0} delay={0.3} duration={1.6} />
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
            <AnimatedNumber value={score} format={eur} from={0} delay={2.1} duration={1.6} />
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
