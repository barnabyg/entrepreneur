import { motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import {
  applyBankLoan,
  BANK_AMOUNT,
  BANK_NAME,
  BANK_RATE,
  BANK_TERM_MONTHS,
  bankPayment,
  canApplyBankLoan,
} from '../engine/bank';
import { BANK_APPETITE } from '../engine/businessCase';
import type { GameEvent, GameState } from '../engine/state';
import { BusinessCaseModal, GrantReveal, type Funder } from './businessCase';
import { endOfMonth, gbp } from './format';
import type { Update } from './update';
import { RouteHead } from './widgets';

const BANK_FUNDER: Funder = {
  audience: BANK_NAME.toUpperCase(),
  appetite: BANK_APPETITE,
  amount: BANK_AMOUNT,
  block: canApplyBankLoan,
};

/** The bank start-up loan as a funding route on the roadmap. */
export function BankRoute({ state, update }: { state: GameState; update: Update }) {
  const [open, setOpen] = useState(false);
  const loan = state.ops.loans.find((l) => l.name === BANK_NAME);
  const apps = state.funding.applications.filter((a) => a.kind === 'bank');
  const pending = apps.find((a) => a.status === 'pending');
  const offered = state.inbox.some((e) => e.kind === 'bankOffer');
  const last = apps.at(-1);
  const rejected = last?.status === 'rejected' ? last : undefined;
  return (
    <div className={`route ${loan ? 'used' : pending || offered ? 'active' : ''}`}>
      <RouteHead
        who="bank"
        title="Bank start-up loan"
        amount={gbp(BANK_AMOUNT)}
        time="Decision at the end of the month"
      />
      {loan ? (
        <span className="route-catch">
          {gbp(loan.monthlyPayment)} a month, last payment at the{' '}
          {endOfMonth(state.ops.month + loan.monthsLeft - 1, state.ops.month)}. Personally
          guaranteed: if the company fails, you still owe {gbp(loan.balance)}.
        </span>
      ) : pending ? (
        <span className="route-catch">
          {BANK_NAME} is reading your case. Decision at the{' '}
          {endOfMonth(pending.decideMonth, state.ops.month)}.
        </span>
      ) : offered ? (
        <span className="route-catch">The bank has made you an offer. Read the terms.</span>
      ) : (
        <>
          <span className="route-catch">
            {rejected
              ? `Turned down in month ${rejected.decideMonth}. Firm up your estimates and reapply.`
              : `Keep every share, but repay ${gbp(bankPayment())} a month for ${BANK_TERM_MONTHS / 12} years and guarantee it personally. Decided within the month.`}
          </span>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              setOpen(true);
            }}
          >
            Show the bank your case…
          </button>
        </>
      )}
      {open && (
        <BusinessCaseModal
          state={state}
          funder={BANK_FUNDER}
          onClose={() => {
            setOpen(false);
          }}
          onApply={() => {
            update(applyBankLoan);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** Under the bank's offer or letter: the decision, then for an offer the debt and the catch. */
export function BankDecision({ event }: { event: GameEvent }) {
  return (
    <>
      <GrantReveal event={event} judge="The bank" />
      {event.kind === 'bankOffer' && <LoanTerms event={event} />}
    </>
  );
}

const W = 420;
const H = 96;

/** What you'd owe month by month, and the personal guarantee you'd sign for it. */
function LoanTerms({ event }: { event: GameEvent }) {
  const reduce = useReducedMotion() ?? false;
  const amount = event.data.amount ?? BANK_AMOUNT;
  const rate = event.data.rate ?? BANK_RATE;
  const months = event.data.months ?? BANK_TERM_MONTHS;
  const payment = event.data.payment ?? bankPayment();
  const balances: number[] = [amount];
  let owed = amount;
  for (let m = 0; m < months; m++) {
    owed = Math.max(0, owed - (payment - (owed * rate) / 12));
    balances.push(owed);
  }
  const x = (m: number) => (m / months) * W;
  const y = (v: number) => H - (v / amount) * (H - 8);
  const line = balances.map((v, m) => `${m ? 'L' : 'M'}${x(m).toFixed(1)},${y(v).toFixed(1)}`);
  const area = `${line.join(' ')} L${W},${H} L0,${H} Z`;
  const years = Array.from({ length: Math.floor(months / 12) + 1 }, (_, i) => i);
  return (
    <div className="loan-terms">
      <div className="loan-figures">
        <span>
          <strong>{gbp(payment)}</strong> a month
        </span>
        <span>
          <strong>{gbp(payment * months)}</strong> repaid in all
        </span>
        <span>
          <strong>{(rate * 100).toFixed(1)}%</strong> over {months / 12} years
        </span>
      </div>
      <svg
        className="loan-chart"
        viewBox={`0 0 ${W} ${H + 16}`}
        role="img"
        aria-label={`Debt falls from ${gbp(amount)} to zero over ${months} months`}
      >
        <motion.path
          d={area}
          fill="#FCE3D3"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 1.8 }}
        />
        <motion.path
          d={line.join(' ')}
          fill="none"
          stroke="#C2410C"
          strokeWidth="2.5"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1, delay: 1.8, ease: 'easeOut' }}
        />
        {years.map((yr) => (
          <text key={yr} x={Math.min(W - 14, x(yr * 12))} y={H + 13} className="loan-tick">
            {yr === 0 ? 'now' : `yr ${yr}`}
          </text>
        ))}
        <text x={W - 6} y="14" textAnchor="end" className="loan-label">
          Debt: {gbp(amount)}, falling to £0
        </text>
      </svg>
      <div className="guarantee" role="note">
        <strong>Personal guarantee</strong>
        <span>
          If the company can't repay, the bank comes to you. Closing the company does not clear this
          debt: your own savings are on the line.
        </span>
        <span className="guarantee-sign" aria-hidden="true">
          Signed: the founder
        </span>
      </div>
    </div>
  );
}
