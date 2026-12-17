import { motion, useReducedMotion } from 'motion/react';
import { useMemo, useState } from 'react';
import { pendingApplications } from '../engine/applications';
import {
  approvalChance,
  buildBusinessCase,
  GRANT_APPETITE,
  type Appetite,
  type Assumption,
} from '../engine/businessCase';
import { applyGrant, canApplyGrant, GRANT_AMOUNT, GRANT_MONTHS } from '../engine/grant';
import { productById } from '../engine/products';
import type { GameEvent, GameState } from '../engine/state';
import { gbp, formatFact, num, pct } from './format';
import { Modal } from './modals';
import type { Update } from './update';
import { Avatar, RouteHead } from './widgets';

// ---------- Funding route card ----------

/** The grant as a funding route, with the business case preview behind it. */
export function GrantRoute({ state, update }: { state: GameState; update: Update }) {
  const [open, setOpen] = useState(false);
  const grants = state.funding.applications.filter((a) => a.kind === 'grant');
  const pending = grants.find((a) => a.status === 'pending');
  const won = grants.find((a) => a.status === 'approved');
  const last = grants.at(-1);
  const rejected = last?.status === 'rejected' ? last : undefined;
  return (
    <div className={`route ${won ? 'used' : pending ? 'active' : ''}`}>
      <RouteHead
        who="grant"
        title="Innovation grant"
        amount={gbp(GRANT_AMOUNT)}
        time={`Decision in ${GRANT_MONTHS} months`}
      />
      {won ? (
        <span className="route-catch">Awarded in month {won.decideMonth}. No shares given up.</span>
      ) : pending ? (
        <span className="route-catch">
          The panel is reading your case. Decision at the end of month {pending.decideMonth}.
        </span>
      ) : (
        <>
          <span className="route-catch">
            {rejected
              ? `Turned down in month ${rejected.decideMonth}. Firm up your estimates and reapply.`
              : `No shares, no repayment. Needs a business case; the decision takes ${GRANT_MONTHS} months.`}
          </span>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              setOpen(true);
            }}
          >
            Preview business case…
          </button>
        </>
      )}
      {open && (
        <BusinessCaseModal
          state={state}
          funder={GRANT_FUNDER}
          onClose={() => {
            setOpen(false);
          }}
          onApply={() => {
            update(applyGrant);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** Who reads the business case, and on what terms. */
export interface Funder {
  /** Shown in the kicker: "AS {audience} SEES IT". */
  audience: string;
  appetite: Appetite;
  amount: number;
  /** Why applying is blocked, or null. */
  block: (s: GameState) => string | null;
}

const GRANT_FUNDER: Funder = {
  audience: 'THE GRANT PANEL',
  appetite: GRANT_APPETITE,
  amount: GRANT_AMOUNT,
  block: canApplyGrant,
};

// ---------- Pending applications beside the roadmap ----------

export function PendingApplications({ state }: { state: GameState }) {
  const pending = pendingApplications(state);
  if (pending.length === 0) return null;
  return (
    <span className="pending-apps">
      {pending.map((a) => {
        const name = a.kind === 'bank' ? 'Bank loan' : 'Grant';
        return (
          <span
            key={`${a.kind}-${a.appliedMonth}`}
            className="pending-app"
            title={`${name} application: decision at the end of month ${a.decideMonth}`}
          >
            <Hourglass />
            {a.kind === 'bank' ? 'Bank' : 'Grant'} · m{a.decideMonth}
          </span>
        );
      })}
    </span>
  );
}

function Hourglass() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M2.5 1h7M2.5 11h7M3.5 1c0 3 5 3 5 5s-5 2-5 5M8.5 1c0 3-5 3-5 5s5 2 5 5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ---------- The business case document ----------

export function BusinessCaseModal({
  state,
  funder,
  onApply,
  onClose,
}: {
  state: GameState;
  funder: Funder;
  onApply: () => void;
  onClose: () => void;
}) {
  const c = useMemo(() => buildBusinessCase(state), [state]);
  const chance = approvalChance(c, funder.appetite);
  const block = funder.block(state);
  const product = productById(state.productId);
  const weak = c.assumptions.filter((a) => a.weak).length;
  return (
    <Modal label="Business case">
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 560 }}>
          <span className="kicker">BUSINESS CASE · AS {funder.audience} SEES IT</span>
          <h1>{product.name}: the one-page plan</h1>
          <span style={{ color: 'var(--night-text)' }}>
            Built from your own estimates, not the truth. Funders back plans they can believe: every
            guess you have not tested counts against you.
          </span>
        </div>
        <ChanceGauge chance={chance} />
      </div>
      <div className="modal-body">
        <div className="case-figures">
          <Figure label="Projected sales" value={`${num(c.unitsPerMonth)}/month`} />
          <Figure label="First-year revenue" value={gbp(c.revenueYear)} />
          <Figure
            label="Margin per unit"
            value={gbp(c.unitMargin)}
            bad={c.unitMargin <= 0}
            note={`at ${gbp(c.price)}, after factory, shipping, returns and VAT; before ads`}
          />
          <Figure
            label="Cash still needed"
            value={gbp(c.cashNeed)}
            note="prototype, first 1,000 units and three months' selling"
          />
        </div>
        <div>
          <div className="case-table-head">
            <h2>Assumptions</h2>
            <span className="hint">
              {weak === 0
                ? 'Every key assumption has evidence behind it.'
                : `${weak} weak assumption${weak === 1 ? '' : 's'} highlighted.`}
            </span>
          </div>
          <ul className="case-assumptions">
            {c.assumptions.map((a) => (
              <AssumptionRow key={a.fact} a={a} />
            ))}
          </ul>
        </div>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-big" onClick={onClose}>
            Not yet
          </button>
          <button
            type="button"
            className="btn btn-primary btn-big"
            disabled={block !== null}
            title={block ?? undefined}
            onClick={onApply}
          >
            Apply for {gbp(funder.amount)} · {pct(chance)} chance
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Figure({
  label,
  value,
  note,
  bad,
}: {
  label: string;
  value: string;
  note?: string;
  bad?: boolean;
}) {
  return (
    <div className={`case-figure ${bad ? 'bad' : ''}`}>
      <span className="stat-label">{label}</span>
      <strong>{value}</strong>
      {note && <span className="hint">{note}</span>}
    </div>
  );
}

function AssumptionRow({ a }: { a: Assumption }) {
  const [lo, hi] = a.range;
  return (
    <li className={`case-row ${a.weak ? 'weak' : ''}`}>
      <div className="case-row-main">
        <strong>{a.label}</strong>
        <span>
          {formatFact(a.fact, a.median)}{' '}
          <span className="hint">
            ({formatFact(a.fact, lo)}–{formatFact(a.fact, hi)})
          </span>
        </span>
        <span className="case-source">{a.source}</span>
        <span
          className="case-meter"
          role="meter"
          aria-label={`${a.label} precision`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(a.precision * 100)}
        >
          <motion.span
            initial={{ scaleX: 0 }}
            animate={{ scaleX: Math.max(0.04, a.precision) }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          />
        </span>
      </div>
      {a.weak && (
        <span className="case-concern">
          <strong>Weak:</strong> {a.concern} {a.fix}
        </span>
      )}
    </li>
  );
}

/** Half-dial showing the approval chance, sweeping up to its value. */
function ChanceGauge({ chance }: { chance: number }) {
  const reduce = useReducedMotion();
  const colour = chance >= 0.5 ? '#5EEAD4' : chance >= 0.25 ? '#FDBA74' : '#FCA5A5';
  const arc = 'M 12 70 A 58 58 0 0 1 128 70';
  return (
    <div className="case-gauge" aria-label={`Approval chance ${pct(chance)}`} role="img">
      <svg width="140" height="82" viewBox="0 0 140 82" aria-hidden="true">
        <path d={arc} fill="none" stroke="#3A3F45" strokeWidth="12" strokeLinecap="round" />
        <motion.path
          d={arc}
          fill="none"
          stroke={colour}
          strokeWidth="12"
          strokeLinecap="round"
          initial={{ pathLength: reduce ? chance : 0 }}
          animate={{ pathLength: Math.max(0.01, chance) }}
          transition={{ duration: reduce ? 0 : 0.9, ease: 'easeOut' }}
        />
      </svg>
      <strong style={{ color: colour }}>{pct(chance)}</strong>
      <span>approval chance</span>
    </div>
  );
}

// ---------- The decision reveal ----------

/**
 * The panel's decision: the approval zone, then the panel's draw sweeping across and
 * settling inside it (approved) or beyond it (rejected), then the stamp.
 */
export function GrantReveal({
  event,
  judge = 'The panel',
}: {
  event: GameEvent;
  /** Who decided, as the subject of a sentence. */
  judge?: string;
}) {
  const reduce = useReducedMotion() ?? false;
  const chance = event.data.chance ?? 0;
  const roll = event.data.roll ?? 0;
  const approved = event.kind === 'grantApproved' || event.kind === 'bankOffer';
  const settle = reduce ? 0 : 1.6;
  return (
    <div className="grant-reveal">
      <div className="grant-reveal-head">
        <Avatar id={event.character} size={36} />
        <span className="hint">
          Your case gave a {pct(chance)} chance. {judge}'s verdict landed at {pct(roll)}.
        </span>
      </div>
      <div className="grant-track" aria-hidden="true">
        <span className="grant-zone" style={{ width: `${chance * 100}%` }} />
        {/* The rail spans the track, so translating it by n% moves the needle to n%. */}
        <motion.span
          className="grant-needle-rail"
          initial={{ x: reduce ? `${roll * 100}%` : '0%' }}
          animate={{ x: reduce ? `${roll * 100}%` : ['0%', '96%', '30%', `${roll * 100}%`] }}
          transition={{ duration: settle, ease: 'easeInOut', times: [0, 0.45, 0.75, 1] }}
        >
          <span className="grant-needle" />
        </motion.span>
      </div>
      <div className="grant-legend">
        <span>
          <i className="yes" /> Approve: below {pct(chance)}
        </span>
        <span>
          <i className="no" /> Reject
        </span>
      </div>
      <motion.div
        className={`grant-stamp ${approved ? 'yes' : 'no'}`}
        initial={reduce ? false : { opacity: 0, scale: 1.8, rotate: -14 }}
        animate={{ opacity: 1, scale: 1, rotate: -6 }}
        transition={{ delay: settle, type: 'spring', stiffness: 320, damping: 18 }}
      >
        {approved ? `Approved · ${gbp(event.data.amount ?? GRANT_AMOUNT)}` : 'Not this time'}
      </motion.div>
    </div>
  );
}
