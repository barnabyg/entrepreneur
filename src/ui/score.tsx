import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { MAX_MONTHS } from '../engine/game';
import {
  companyValue,
  founderScore,
  netAssets,
  preferenceNote,
  PROFIT_MULTIPLE,
  trailingProfit,
  TRAILING_MONTHS,
} from '../engine/score';
import type { GameState } from '../engine/state';
import { gbp } from './format';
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

/** How the score works, in plain words: on the start screen and in the top-bar tooltip. */
export const SCORE_RULE =
  `Your score is your share of what the company is worth at the end: ${PROFIT_MULTIPLE}× its ` +
  `operating profit over the last ${TRAILING_MONTHS} months. ` +
  'Cash in the bank does not add to that. It only counts as a floor: if profit is small, the ' +
  'company is worth its net assets instead (cash, stock and money owed to you, less loans). ' +
  'An angel investor gets their money back before you when the company is worth little more ' +
  'than that.';

const pctFormat = (n: number) => `${Math.round(n * 100)}%`;

/**
 * Top-bar ownership: your share as a bar that visibly shrinks, with a flash of the slice
 * given away, whenever you sell equity.
 */
export function OwnershipStat({ ownership, note }: { ownership: number; note?: string | null }) {
  const previous = useRef(ownership);
  const [given, setGiven] = useState<{ from: number; key: number } | null>(null);
  useEffect(() => {
    if (ownership < previous.current) {
      setGiven({ from: previous.current, key: Date.now() });
    }
    previous.current = ownership;
  }, [ownership]);
  return (
    <div
      className="stat ownership-stat"
      title={`Your share of the company.${note ? ` ${note}` : ''} ${SCORE_RULE}`}
    >
      <span className="stat-label">
        You own <span aria-hidden="true">ⓘ</span>
      </span>
      <span className="stat-value">
        <AnimatedNumber value={ownership} format={pctFormat} duration={1.2} />
      </span>
      <div
        className="own-track"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ownership * 100)}
        aria-label={`You own ${pctFormat(ownership)} of the company`}
      >
        <motion.div
          className="own-fill"
          initial={false}
          animate={{ width: `${ownership * 100}%` }}
          transition={{ duration: 1.2, ease: 'easeInOut' }}
        />
        {given && (
          <motion.div
            key={given.key}
            className="own-given"
            style={{ left: `${ownership * 100}%`, width: `${(given.from - ownership) * 100}%` }}
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ delay: 1.2, duration: 1.6 }}
          />
        )}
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
  const preference = preferenceNote(state);
  const basis =
    PROFIT_MULTIPLE * profit >= assets && profit > 0
      ? `${PROFIT_MULTIPLE}× the last twelve months' operating profit of ${gbp(profit)}.`
      : `Valued at its net assets: cash, stock and money owed to you, less loans.`;
  return (
    <section className="score-reveal" aria-label="Your score">
      <div className="score-figures">
        <div>
          <span className="score-label">The company is worth</span>
          <span className="score-value">
            <AnimatedNumber value={value} format={gbp} from={0} delay={0.3} duration={1.6} />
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
            <AnimatedNumber value={score} format={gbp} from={0} delay={2.1} duration={1.6} />
          </span>
          <span className="score-note">
            {ownPct === 100
              ? 'You kept the whole company.'
              : `You own ${ownPct}%. Investors and backers own the rest.`}
            {preference && ` ${preference}`}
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
