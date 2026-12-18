import { motion } from 'motion/react';
import { useState } from 'react';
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
import { gbp, gbpK, num, pct } from './format';
import type { Update } from './update';
import { RouteHead } from './widgets';
import { ANGEL_AMOUNT, ANGEL_EVIDENCE, ANGEL_TRACTION_AMOUNT, evidence } from '../engine/events';
import { canCrowdfund, CROWDFUNDING_FEE } from '../engine/game';
import { adFloor, pendingCheckpoints, TARGET_WINDOW } from '../engine/investorTargets';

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
  // Quitting can't be undone, so the button asks first.
  const [confirmQuit, setConfirmQuit] = useState(false);
  const prototype = state.prototype.status === 'done';
  return (
    <div className="routes">
      <div className={`route ${dayJob ? 'active' : 'used'}`}>
        <RouteHead
          who="boss"
          title="Day job"
          amount={dayJob ? `+${gbp(DAY_JOB_INCOME)}/mo` : 'Quit'}
          time={dayJob ? 'Every stage takes twice as long' : 'Full time: normal pace'}
        />
        {dayJob ? (
          <>
            <span className="route-catch">Slow, and a rival may launch first.</span>
            {confirmQuit && quitBlock === null ? (
              <div role="group" aria-label="Confirm quitting the day job">
                <span className="route-catch">
                  Are you sure? The {gbp(DAY_JOB_INCOME)}/month salary stops for good. Every stage
                  then goes at normal pace.
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-small btn-primary"
                    onClick={() => {
                      setConfirmQuit(false);
                      update(quitDayJob);
                    }}
                  >
                    Quit for good
                  </button>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      setConfirmQuit(false);
                    }}
                  >
                    Keep the job
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-small"
                disabled={quitBlock !== null}
                title={quitBlock ?? undefined}
                onClick={() => {
                  setConfirmQuit(true);
                }}
              >
                Quit and go full time
              </button>
            )}
          </>
        ) : (
          <span className="route-catch">No salary coming in any more.</span>
        )}
      </div>
      <div className={`route ${family ? 'used' : ''}`}>
        <RouteHead
          who="family"
          title="Friends and family"
          amount={gbp(family?.amount ?? offer.amount)}
          time="Money now"
        />
        {family ? (
          <span className="route-catch">
            {family.terms === 'loan'
              ? `Lent by ${family.who}: ${gbp(familyLoanPayment(family.amount))} a month back.`
              : `In from ${family.who} for ${pct(family.share)}.`}{' '}
            Their savings ride on this.
          </span>
        ) : (
          <>
            <span className="route-catch">
              From {offer.who}: for {pct(offer.share)} of the company, or as a loan at{' '}
              {pct(FAMILY_LOAN_RATE)} ({gbp(familyLoanPayment(offer.amount))} a month for{' '}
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
        amount={`${gbpK(ANGEL_AMOUNT)}–${gbpK(ANGEL_TRACTION_AMOUNT)}`}
        time="Money at once, when she offers"
      />
      {!prototype ? (
        <Locked>Needs a finished prototype.</Locked>
      ) : state.stats.investorTaken ? (
        <>
          <span className="route-catch">Marta is on board. She owns part of the company now.</span>
          <AngelTargets state={state} />
        </>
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

/**
 * Marta's revenue checkpoints. A pending one shows the run rate until its 3-month window opens,
 * then the revenue that window has banked and what its remaining months need, so the line
 * agrees with the verdict at the end of the checkpoint month.
 */
function AngelTargets({ state }: { state: GameState }) {
  const investor = state.investor;
  if (!investor || investor.checkpoints.length === 0) return null;
  const pending = new Map(pendingCheckpoints(state).map((p) => [p.month, p]));
  const floor = adFloor(state);
  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}
      aria-label="Marta's growth targets"
    >
      <span className="hint">
        Her targets: average monthly revenue over the three months to each checkpoint.
      </span>
      {investor.checkpoints.map((c) => {
        const p = c.status === 'pending' ? pending.get(c.month) : undefined;
        // Once the window opens, the meter fills with what it has banked towards the total.
        const shown = p
          ? p.monthsLeft < TARGET_WINDOW
            ? p.counted / TARGET_WINDOW
            : p.average
          : (c.average ?? 0);
        const share = Math.min(1, shown / c.target);
        return (
          <div key={c.month} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="hint">
              Month {c.month}: {gbp(c.target)} a month ·{' '}
              {p
                ? p.progress
                : c.status === 'met'
                  ? `met (${gbp(shown)})`
                  : `missed (${gbp(shown)})`}
            </span>
            <div
              className="progress"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={c.target}
              aria-valuenow={Math.round(shown)}
              aria-label={`Month ${c.month} target: ${gbp(shown)} of ${gbp(c.target)}`}
            >
              <div
                style={{
                  width: `${share * 100}%`,
                  background:
                    c.status === 'missed' ? '#B91C1C' : share >= 1 ? '#0F766E' : undefined,
                }}
              />
            </div>
          </div>
        );
      })}
      {floor > 0 && (
        <span className="hint">
          After a missed target, Marta insists on at least {gbp(floor)} a month of ads until the end
          of month {investor.adFloor?.untilMonth}.
        </span>
      )}
      {investor.equityLost > 0 && (
        <span className="hint">
          Missed targets have cost you {pct(investor.equityLost)} of the company.
        </span>
      )}
    </div>
  );
}

/** A checkpoint pop-up: the 3-month average against Marta's target. */
export function AngelCheckpointDetail({ event }: { event: GameEvent }) {
  const target = event.data.target ?? 0;
  const average = event.data.average ?? 0;
  const share = target > 0 ? Math.min(1, average / target) : 0;
  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
      aria-label={`${gbp(average)} a month against ${gbp(target)}`}
    >
      <span className="hint">
        Month {event.data.month}: {gbp(average)} a month against her {gbp(target)}
      </span>
      <div className="progress" aria-hidden="true">
        <div style={{ width: `${share * 100}%`, background: share >= 1 ? '#0F766E' : '#B91C1C' }} />
      </div>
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
            {gbp(CROWDFUNDING_FEE)} fee. Hit your goal and backers pay up front; miss it and you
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
