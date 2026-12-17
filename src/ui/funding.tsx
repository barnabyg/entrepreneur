import {
  askFamily,
  canAskFamily,
  canQuitDayJob,
  DAY_JOB_INCOME,
  familyOffer,
  quitDayJob,
} from '../engine/funding';
import type { GameState } from '../engine/state';
import { BankRoute } from './bank';
import { GrantRoute } from './businessCase';
import { eur } from './format';

/** The Funding stage on the roadmap: the early routes side by side, with their catch. */
export function FundingStage({
  state,
  update,
}: {
  state: GameState;
  update: (fn: (g: GameState) => GameState) => void;
}) {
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
            In from {family.who} for {Math.round(family.share * 100)}%. Their savings ride on this.
          </span>
        ) : (
          <>
            <span className="route-catch">
              From {offer.who} for {Math.round(offer.share * 100)}%. If it fails, their savings go
              with it.
            </span>
            <button
              type="button"
              className="btn btn-small"
              disabled={familyBlock !== null}
              title={familyBlock ?? undefined}
              onClick={() => {
                update(askFamily);
              }}
            >
              Ask {offer.who}
            </button>
          </>
        )}
      </div>
      <GrantRoute state={state} update={update} />
      <BankRoute state={state} update={update} />
      <span className="hint">Investors and crowdfunding need a finished prototype.</span>
    </div>
  );
}
