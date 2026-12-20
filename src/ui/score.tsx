import { motion } from 'motion/react';
import { useState } from 'react';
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
import { ownershipNote } from '../engine/investorTargets';
import { type HolderId, ownershipBreakdown, ownershipHeadline } from '../engine/ownership';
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

const pctFormat = (n: number) => `${Math.round(n)}%`;

/**
 * The ownership headline, in the top bar every month: "You own 71% of your company. Marta
 * has 29%." When the stake drops, the figure counts down, the slice given away flashes on the
 * bar, and the sentence naming whoever took it lights up. "Who owns it" lists every holder.
 */
export function OwnershipHeadline({ state }: { state: GameState }) {
  const headline = ownershipHeadline(state);
  const holders = ownershipBreakdown(state);
  const note = ownershipNote(state);
  const shares = Object.fromEntries(holders.map((h) => [h.id, h.share])) as Partial<
    Record<HolderId, number>
  >;
  const mine = shares.founder ?? 0;
  const key = holders.map((h) => `${h.id}:${h.share}`).join(',');
  // Compare with the holdings last shown, during render (React's derived-state pattern).
  const [seen, setSeen] = useState({ key, shares });
  const [given, setGiven] = useState<{ from: number; to: HolderId | null; key: number } | null>(
    null,
  );
  if (seen.key !== key) {
    const was = seen.shares.founder ?? 0;
    if (mine < was) {
      // Whoever's holding grew the most took the slice.
      let to: HolderId | null = null;
      let most = 0;
      for (const h of holders) {
        const grew = h.share - (seen.shares[h.id] ?? 0);
        if (h.id !== 'founder' && grew > most) {
          most = grew;
          to = h.id;
        }
      }
      setGiven({ from: was, to, key: (given?.key ?? 0) + 1 });
    }
    setSeen({ key, shares });
  }
  return (
    <div className="own-headline" title={`${headline.text}${note ? ` ${note}` : ''} ${SCORE_RULE}`}>
      <span className="own-mine">
        You own{' '}
        <strong>
          <AnimatedNumber value={headline.percent} format={pctFormat} duration={1.2} />
        </strong>{' '}
        of your company.
      </span>
      <div
        className="own-track"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={headline.percent}
        aria-label={headline.text}
      >
        <motion.div
          className="own-fill"
          initial={false}
          animate={{ width: `${mine * 100}%` }}
          transition={{ duration: 1.2, ease: 'easeInOut' }}
        />
        {given && (
          <motion.div
            key={given.key}
            className="own-given"
            style={{ left: `${mine * 100}%`, width: `${(given.from - mine) * 100}%` }}
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ delay: 1.2, duration: 1.6 }}
          />
        )}
      </div>
      {headline.others.map((o) => (
        <motion.span
          key={given?.to === o.id ? `${o.id}-${given.key}` : o.id}
          className="own-other"
          initial={
            given?.to === o.id ? { backgroundColor: 'rgba(251, 146, 60, 0.55)', y: -6 } : false
          }
          animate={{ backgroundColor: 'rgba(251, 146, 60, 0)', y: 0 }}
          transition={{ duration: 2.4, ease: 'easeOut' }}
        >
          {o.text}
        </motion.span>
      ))}
      <details className="own-breakdown">
        <summary>
          Who owns it <span aria-hidden="true">ⓘ</span>
        </summary>
        <div className="own-breakdown-panel">
          <ul>
            {holders.map((h) => (
              <li key={h.id}>
                <span>{h.id === 'founder' ? 'You' : h.who}</span>
                <span>{h.percent}%</span>
              </li>
            ))}
          </ul>
          {note && <p>{note}</p>}
          <p>{SCORE_RULE}</p>
        </div>
      </details>
    </div>
  );
}

/** The win reveal: what the company is worth, how much of it is yours, and who owns the rest. */
export function ScoreReveal({ state }: { state: GameState }) {
  const value = companyValue(state);
  const score = founderScore(state);
  const profit = trailingProfit(state);
  const assets = netAssets(state);
  const headline = ownershipHeadline(state);
  const holders = ownershipBreakdown(state);
  const preference = preferenceNote(state);
  const basis =
    PROFIT_MULTIPLE * profit >= assets && profit > 0
      ? `${PROFIT_MULTIPLE}× the last twelve months' operating profit of ${gbp(profit)}.`
      : `Valued at its net assets: cash, stock and money owed to you, less loans.`;
  return (
    <section className="score-reveal" aria-label="Your score">
      <h2 className="score-headline">{headline.text}</h2>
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
            {headline.percent === 100
              ? 'You kept the whole company.'
              : `Your ${headline.percent}% of what the company is worth.`}
            {preference && ` ${preference}`}
          </span>
        </motion.div>
      </div>
      <div className="ownership-bar" aria-hidden="true">
        {holders.map((h, i) => (
          <motion.div
            key={h.id}
            className={`ownership-holder ownership-${h.id}`}
            title={`${h.id === 'founder' ? 'You' : h.who} ${h.percent}%`}
            initial={{ flexGrow: 0 }}
            animate={{ flexGrow: h.share }}
            transition={{ delay: 1.6 + i * 0.3, duration: 1, ease: 'easeOut' }}
          >
            <span>
              {h.id === 'founder' ? 'You' : h.who} {h.percent}%
            </span>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
