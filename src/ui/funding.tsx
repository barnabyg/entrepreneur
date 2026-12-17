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
import { eur, eurK, num, pct } from './format';
import type { Update } from './update';
import { RouteHead } from './widgets';
import { ANGEL_AMOUNT, ANGEL_EVIDENCE, ANGEL_TRACTION_AMOUNT, evidence } from '../engine/events';
import { canCrowdfund, CROWDFUNDING_FEE } from '../engine/game';

/** The Funding stage on the roadmap: every route side by side, with its amount, time and catch. */
export function FundingStage({
  state,
  update,
  onCrowdfund,
}: {
  state: GameState;
  update: Update;
  onCrowdfund: () => void;
}) {
  const { dayJob, family } = state.funding;
  const offer = familyOffer(state);
  const familyBlock = canAskFamily(state);
  const quitBlock = canQuitDayJob(state);
  const prototype = state.prototype.status === 'done';
  return (
    <div className="routes">
      <div className={`route ${dayJob ? 'active' : 'used'}`}>
        <RouteHead
          who="boss"
          title="Day job"
          amount={dayJob ? `+${eur(DAY_JOB_INCOME)}/mo` : 'Quit'}
          time={dayJob ? 'Every stage takes twice as long' : 'Full time: normal pace'}
        />
        {dayJob ? (
          <>
            <span className="route-catch">Slow, and a rival may launch first.</span>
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
          <span className="route-catch">No salary coming in any more.</span>
        )}
      </div>
      <div className={`route ${family ? 'used' : ''}`}>
        <RouteHead
          who="family"
          title="Friends and family"
          amount={eur(family?.amount ?? offer.amount)}
          time="Money now"
        />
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
              From {offer.who}: for {pct(offer.share)} of the company, or as a loan at{' '}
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
      <AngelRoute state={state} />
      <CrowdfundRoute state={state} onCrowdfund={onCrowdfund} />
      {!prototype && (
        <span className="hint">Investors and backers want to see a finished prototype.</span>
      )}
    </div>
  );
}

function Locked({ children }: { children: string }) {
  return (
    <span className="route-catch route-locked">
      <span aria-hidden="true">🔒 </span>
      {children}
    </span>
  );
}

/** The angel: equity for evidence. She makes the offer herself once she sees enough. */
function AngelRoute({ state }: { state: GameState }) {
  const prototype = state.prototype.status === 'done';
  const made = state.offersMade.includes('angelOffer');
  const waiting = state.inbox.some((e) => e.kind === 'angelOffer');
  const have = Math.min(ANGEL_EVIDENCE, evidence(state));
  return (
    <div
      className={`route ${prototype ? '' : 'locked'} ${state.stats.investorTaken ? 'used' : ''}`}
    >
      <RouteHead
        who="marta"
        title="Angel investor"
        amount={`${eurK(ANGEL_AMOUNT)}–${eurK(ANGEL_TRACTION_AMOUNT)}`}
        time="Money at once, when she offers"
      />
      {!prototype ? (
        <Locked>Needs a finished prototype.</Locked>
      ) : state.stats.investorTaken ? (
        <span className="route-catch">Marta is on board. She owns part of the company now.</span>
      ) : waiting ? (
        <span className="route-catch">Marta has made you an offer.</span>
      ) : made ? (
        <span className="route-catch">You turned Marta down. She may not ask again.</span>
      ) : (
        <span className="route-catch">
          A large stake for a big cheque. She calls once she sees evidence: {have} of{' '}
          {ANGEL_EVIDENCE} so far (tested estimates, or 300 sales).
        </span>
      )}
    </div>
  );
}

/** Crowdfunding: pre-sell to backers. Raises money and proves demand, or raises nothing. */
function CrowdfundRoute({ state, onCrowdfund }: { state: GameState; onCrowdfund: () => void }) {
  const cf = state.crowdfunding;
  const block = canCrowdfund(state);
  const prototype = state.prototype.status === 'done';
  return (
    <div className={`route ${prototype ? '' : 'locked'} ${cf.success ? 'used' : ''}`}>
      <RouteHead
        who="backers"
        title="Crowdfunding"
        amount="Pre-sales"
        time="A one-month campaign"
      />
      {!prototype ? (
        <Locked>Needs a finished prototype.</Locked>
      ) : cf.status === 'running' ? (
        <span className="route-catch">Campaign running this month.</span>
      ) : cf.status === 'done' ? (
        <span className="route-catch">
          {cf.success
            ? `${num(cf.pledgedUnits)} backers paid up front. You owe them the product.`
            : 'Missed its goal. No money raised.'}
        </span>
      ) : (
        <>
          <span className="route-catch">
            {eur(CROWDFUNDING_FEE)} fee. Hit your goal and backers pay up front; miss it and you
            raise nothing.
          </span>
          <button
            type="button"
            className="btn btn-small"
            disabled={block !== null}
            title={block ?? undefined}
            onClick={onCrowdfund}
          >
            Plan a campaign…
          </button>
        </>
      )}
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
