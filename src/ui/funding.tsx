import { motion } from 'motion/react';
import {
  askFamily,
  canAskFamily,
  canQuitDayJob,
  DAY_JOB_INCOME,
  FAMILY_LOAN_MONTHS,
  FAMILY_LOAN_RATE,
  familyLoanPayment,
  familyOffer,
  quitDayJob,
} from '../engine/funding';
import type { GameEvent, GameState } from '../engine/state';
import { BankRoute } from './bank';
import { GrantRoute } from './businessCase';
import { eur, pct } from './format';
import type { Update } from './update';

/** The Funding stage on the roadmap: the early routes side by side, with their catch. */
export function FundingStage({ state, update }: { state: GameState; update: Update }) {
  const { dayJob, family } = state.funding;
  const offer = familyOffer(state);
  const familyBlock = canAskFamily(state);
  const quitBlock = canQuitDayJob(state);
  return (
    <div className="routes">
      <div className={`route ${dayJob ? 'active' : 'used'}`}>
        <div className="route-top">
          <strong>Day job</strong>
          <span className="route-amount">{dayJob ? `+${eur(DAY_JOB_INCOME)}/mo` : 'Quit'}</span>
        </div>
        {dayJob ? (
          <>
            <span className="route-catch">
              Every stage takes twice as long. A rival may launch first.
            </span>
            <button
              type="button"
              className="btn btn-small"
              disabled={quitBlock !== null}
              title={quitBlock ?? undefined}
              onClick={() => {
                update(quitDayJob);
              }}
            >
              Quit and go full time
            </button>
          </>
        ) : (
          <span className="route-catch">Full time: normal pace, no salary.</span>
        )}
      </div>
      <div className={`route ${family ? 'used' : ''}`}>
        <div className="route-top">
          <strong>Friends and family</strong>
          <span className="route-amount">{eur(family?.amount ?? offer.amount)}</span>
        </div>
        {family ? (
          <span className="route-catch">
            {family.terms === 'loan'
              ? `Lent by ${family.who}: ${eur(familyLoanPayment(family.amount))} a month back.`
              : `In from ${family.who} for ${pct(family.share)}.`}{' '}
            Their savings ride on this.
          </span>
        ) : (
          <>
            <span className="route-catch">
              From {offer.who}, now: for {pct(offer.share)} of the company, or as a loan at{' '}
              {pct(FAMILY_LOAN_RATE)} ({eur(familyLoanPayment(offer.amount))} a month for{' '}
              {FAMILY_LOAN_MONTHS / 12} years). If it fails, their savings go with it.
            </span>
            <div className="route-actions">
              <button
                type="button"
                className="btn btn-small"
                disabled={familyBlock !== null}
                title={familyBlock ?? undefined}
                onClick={() => {
                  update((g) => askFamily(g, 'stake'));
                }}
              >
                For {pct(offer.share)}
              </button>
              <button
                type="button"
                className="btn btn-small"
                disabled={familyBlock !== null}
                title={familyBlock ?? undefined}
                onClick={() => {
                  update((g) => askFamily(g, 'loan'));
                }}
              >
                As a loan
              </button>
            </div>
          </>
        )}
      </div>
      <GrantRoute state={state} update={update} />
      <BankRoute state={state} update={update} />
      <span className="hint">Investors and crowdfunding need a finished prototype.</span>
    </div>
  );
}

const CROWD = 20;

/**
 * A rival got there first: a crowd of future customers, and the share that walks over to the
 * rival's stall for good.
 */
export function RivalDetail({ event }: { event: GameEvent }) {
  const share = event.data.share ?? 0.25;
  const lost = Math.round(CROWD * share);
  return (
    <div
      className="rival-crowd"
      aria-label={`The rival takes about ${pct(share)} of the customers who would have found you`}
    >
      <div className="rival-sides" aria-hidden="true">
        <span>You</span>
        <span>The rival</span>
      </div>
      <div className="rival-dots" aria-hidden="true">
        {Array.from({ length: CROWD }, (_, i) => {
          const gone = i >= CROWD - lost;
          return (
            <motion.span
              key={i}
              className={`rival-dot ${gone ? 'gone' : ''}`}
              initial={{ x: 0, opacity: 0 }}
              animate={{ x: gone ? 36 : 0, opacity: 1 }}
              transition={{
                delay: gone ? 0.6 + (i - (CROWD - lost)) * 0.12 : i * 0.02,
                duration: 0.5,
              }}
            />
          );
        })}
      </div>
      <p className="rival-note">
        About {pct(share)} of the people who would have heard of you from friends buy theirs
        instead. For good.
      </p>
    </div>
  );
}
