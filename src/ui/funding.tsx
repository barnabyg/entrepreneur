import { motion } from 'motion/react';
import { useState } from 'react';
import {
  askFamily,
  canAskFamily,
  canQuitDayJob,
  DAY_JOB_INCOME,
  familyOffer,
  familyOfferText,
  quitDayJob,
} from '../engine/funding';
import { familyOutstanding, PROFITABLE_WORDS } from '../engine/family';
import type { GameEvent, GameState } from '../engine/state';
import { BankRoute } from './bank';
import { GrantRoute } from './businessCase';
import { capitalise, endOfMonth, gbp, num, pct } from './format';
import type { Update } from './update';
import { Modal } from './modals';
import { ChanceGauge, RouteHead } from './widgets';
import {
  ANGEL_MAX_PITCHES,
  angelCase,
  angelPitches,
  angelTerms,
  canPitchAngel,
  chanceWords,
  pitchAngel,
} from '../engine/angel';
import { pendingApplications } from '../engine/applications';
import { canCrowdfund, CROWDFUNDING_FEE } from '../engine/game';
import { adFloor, pendingCheckpoints, TARGET_WINDOW } from '../engine/investorTargets';

/** Every way to raise money, side by side, in a dialog of its own: the routes are too many and
 *  too long for the sidebar, where they pushed the rest of the pipeline off the screen. */
export function FundingModal({
  state,
  update,
  onCrowdfund,
  onClose,
}: {
  state: GameState;
  update: Update;
  onCrowdfund: () => void;
  onClose: () => void;
}) {
  return (
    <Modal label="Ways to raise money" onClose={onClose}>
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="kicker">FUNDING</span>
          <h1>Ways to raise money</h1>
          <span style={{ color: 'var(--night-text)', maxWidth: 620 }}>
            Each route has its amount, how long it takes and its catch. You can use more than one.
          </span>
        </div>
      </div>
      <div className="modal-body">
        <FundingStage state={state} update={update} onCrowdfund={onCrowdfund} />
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-big" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** The funding routes: every route side by side, with its amount, time and catch. */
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
            {family.askedMonth === null
              ? `Lent by ${family.who}. They want it all back once the company is profitable (${PROFITABLE_WORDS}).`
              : familyOutstanding(state) > 0
                ? `${capitalise(family.who)} asked for it back in month ${family.askedMonth}: ${gbp(familyOutstanding(state))} still to repay.`
                : `Repaid to ${family.who} in full.`}{' '}
            {familyOutstanding(state) > 0 && 'Their savings ride on this.'}
          </span>
        ) : (
          <>
            <span className="route-catch">
              {familyOfferText(state)} No shares, no interest. If it fails, their savings go with
              it.
            </span>
            <div className="route-actions">
              <button
                type="button"
                className="btn btn-small"
                disabled={familyBlock !== null}
                title={familyBlock ?? undefined}
                onClick={() => {
                  update(askFamily);
                }}
              >
                Borrow {gbp(offer.amount)}
              </button>
            </div>
          </>
        )}
      </div>
      <GrantRoute state={state} update={update} />
      <BankRoute state={state} update={update} />
      <AngelRoute state={state} update={update} />
      <CrowdfundRoute state={state} onCrowdfund={onCrowdfund} />
      {!prototype && <span className="hint">Backers want to see a finished prototype.</span>}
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

/** The angel: equity for traction. The founder pitches her once the product has been selling. */
function AngelRoute({ state, update }: { state: GameState; update: Update }) {
  const [open, setOpen] = useState(false);
  const block = canPitchAngel(state);
  const pending = pendingApplications(state).find((a) => a.kind === 'angel');
  const offered = state.inbox.some((e) => e.kind === 'angelOffer');
  const pitches = angelPitches(state);
  const last = pitches.at(-1);
  const locked = block?.startsWith('Marta only backs') ?? false;
  return (
    <div
      className={`route ${locked ? 'locked' : ''} ${state.stats.investorTaken ? 'used' : pending || offered ? 'active' : ''}`}
    >
      <RouteHead
        who="marta"
        title="Angel investor"
        amount="Equity"
        time="Pitch her: answer at the end of the month"
      />
      {state.stats.investorTaken ? (
        <>
          <span className="route-catch">Marta is on board. She owns part of the company now.</span>
          <AngelTargets state={state} />
        </>
      ) : pending ? (
        <span className="route-catch">
          Marta is weighing your pitch. Her answer at the{' '}
          {endOfMonth(pending.decideMonth, state.ops.month)}.
        </span>
      ) : offered ? (
        <span className="route-catch">Marta has made you an offer. Read the terms.</span>
      ) : locked ? (
        <Locked>{`${block ?? ''}.`}</Locked>
      ) : (
        <>
          <span className="route-catch">
            {last?.status === 'rejected'
              ? `She said no in month ${last.decideMonth}. ${last.concerns[0] ?? ''}`
              : last?.status === 'approved'
                ? `You turned her offer down in month ${last.decideMonth + 1}.`
                : 'A large stake for a big cheque, judged on your sales, growth and margins.'}{' '}
            {block ??
              `${ANGEL_MAX_PITCHES - pitches.length} pitch${ANGEL_MAX_PITCHES - pitches.length === 1 ? '' : 'es'} left.`}
          </span>
          <button
            type="button"
            className="btn btn-small"
            disabled={block !== null}
            title={block ?? undefined}
            onClick={() => {
              setOpen(true);
            }}
          >
            Pitch Marta…
          </button>
        </>
      )}
      {open && (
        <PitchModal
          state={state}
          onClose={() => {
            setOpen(false);
          }}
          onPitch={() => {
            update(pitchAngel);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

const TERM_LABELS = {
  revenue: 'Revenue',
  growth: 'Growth',
  margin: 'Margin per unit',
  accuracy: 'Your forecasts',
} as const;

/** The pitch as Marta sees it: her chance in plain words, each traction number, her concern. */
function PitchModal({
  state,
  onPitch,
  onClose,
}: {
  state: GameState;
  onPitch: () => void;
  onClose: () => void;
}) {
  const c = angelCase(state);
  const terms = angelTerms(state);
  const block = canPitchAngel(state);
  return (
    <Modal label="Pitch Marta" onClose={onClose}>
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 560 }}>
          <span className="kicker">PITCH · AS MARTA VOSS SEES IT</span>
          <h1>Your traction</h1>
          <span style={{ color: 'var(--night-text)' }}>
            {chanceWords(c.chance)} {c.weakest}
          </span>
        </div>
        <ChanceGauge chance={c.chance} caption="chance of a yes" />
      </div>
      <div className="modal-body">
        <div className="case-figures">
          {c.terms.map((t) => (
            <div key={t.term} className={`case-figure ${t.score < 0.4 ? 'bad' : ''}`}>
              <span className="stat-label">{TERM_LABELS[t.term]}</span>
              <strong>{pct(t.score)}</strong>
              <span className="hint">{t.words.replace(/^Marta wants [^:]*: /, '')}</span>
            </div>
          ))}
        </div>
        <span className="hint">
          If she says yes, she would offer about {gbp(terms.amount)} for {pct(terms.share)} of the
          company, with growth targets set from your {gbp(c.average)} a month: you can still turn it
          down. A no means waiting before you can pitch again.
        </span>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-big" onClick={onClose}>
            Not yet
          </button>
          <button
            type="button"
            className="btn btn-primary btn-big"
            disabled={block !== null}
            title={block ?? undefined}
            onClick={onPitch}
          >
            Pitch her · {pct(c.chance)} chance
          </button>
        </div>
      </div>
    </Modal>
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
