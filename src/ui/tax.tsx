import { motion } from 'motion/react';
import { MAX_MONTHS } from '../engine/game';
import type { GameEvent, GameState } from '../engine/state';
import {
  nextTaxBill,
  PAYMENT_ON_ACCOUNT,
  PROFIT_TAX_RATE,
  taxCalendar,
  YEAR_MONTHS,
} from '../engine/tax';
import { readBillEvent, type BillEventDetail } from '../engine/taxBill';
import { endOfMonth, gbp, gbpK } from './format';

const at = (month: number) => `${((month - 0.5) / MAX_MONTHS) * 100}%`;
const YEARS = Array.from({ length: MAX_MONTHS / YEAR_MONTHS }, (_, i) => i + 1);

/** The tax calendar strip under the cash chart: year ends, bills and estimates as markers. */
export function TaxCalendar({ state }: { state: GameState }) {
  const now = state.ops.month;
  const entries = taxCalendar(state);
  // Plan instalments sit in back-to-back months: show them as one pin.
  const instalments = entries.filter((e) => e.kind === 'instalment');
  const pins = entries
    .filter((e) => e.kind !== 'instalment')
    .map((e) => ({ ...e, count: 1 }))
    .concat(instalments[0] ? [{ ...instalments[0], count: instalments.length }] : []);
  const hasVat = entries.some((e) => e.kind === 'vat');
  const summary = entries
    .map(
      (e) =>
        `${e.label}${e.estimated ? ' (estimate)' : ''} ${gbp(e.amount)} in month ${e.month}${e.status === 'paid' ? ', paid' : ''}`,
    )
    .join('; ');
  return (
    <div
      className={`tax-strip ${hasVat ? 'with-vat' : ''}`}
      aria-label={`Tax calendar. ${summary || 'No tax bills yet.'}`}
    >
      <div className="tax-strip-head">
        <strong>Tax calendar</strong>
        <span className="hint">
          {Math.round(PROFIT_TAX_RATE * 100)}% of each year's profit, due nine months after the year
          ends.
          {hasVat ? ' Gold: VAT, due a month after each quarter.' : ''} Dashed: estimates that firm
          up as the year goes on
        </span>
      </div>
      <div className={`tax-track ${pins.length === 0 ? 'empty' : ''}`}>
        {YEARS.map((y) => (
          <div
            key={y}
            className={`tax-year ${y === Math.ceil(now / YEAR_MONTHS) ? 'current' : ''}`}
            style={{ left: `${((y - 1) / YEARS.length) * 100}%`, width: `${100 / YEARS.length}%` }}
          >
            Year {y}
          </div>
        ))}
        <motion.div
          className="tax-now"
          initial={false}
          animate={{ left: at(Math.min(now, MAX_MONTHS)) }}
          transition={{ type: 'spring', stiffness: 160, damping: 22 }}
          title={`Month ${now}`}
        />
        {pins.map((e) => {
          const soon = e.status === 'due' && e.month - now <= 3 && e.month >= now;
          const cls = [
            'tax-pin',
            e.estimated ? 'estimated' : '',
            e.status,
            e.kind === 'instalment' ? 'instalment' : '',
            e.kind === 'vat' ? 'vat' : '',
            soon && !e.estimated ? 'soon' : '',
            e.amount < 0 ? 'refund' : '',
          ].join(' ');
          return (
            <div
              key={e.id}
              className={cls}
              style={{ left: at(e.month) }}
              title={`${e.count > 1 ? `${e.count} × ` : ''}${e.label}: ${gbp(e.amount)}, ${e.status === 'paid' ? `paid in month ${e.month}` : `due at the ${endOfMonth(e.month, now)}`}`}
            >
              <span className="tax-pin-amount">
                {e.status === 'paid' ? '✓ ' : ''}
                {e.estimated ? '~' : ''}
                {e.count > 1 ? `${e.count}× ` : ''}
                {gbpK(Math.abs(e.amount))}
              </span>
              <span className="tax-pin-dot" />
              <span className="tax-pin-month">M{e.month}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Top-bar stat: the next tax payment and when it lands. */
export function NextTaxStat({ state }: { state: GameState }) {
  const next = nextTaxBill(state);
  const short =
    next !== null &&
    !next.estimated &&
    state.ops.cash < next.amount &&
    next.month - state.ops.month <= 6;
  return (
    <div
      className="stat"
      title={
        next
          ? `The next tax payment the tax office expects: due at the ${endOfMonth(next.month, state.ops.month)}`
          : 'The next tax payment the tax office expects'
      }
    >
      <span className="stat-label">Next tax</span>
      <span className={`stat-value ${short ? 'warn' : ''}`}>
        {next ? `${next.estimated ? '~' : ''}${gbpK(next.amount)}` : '—'}
        {next && <small className="stat-small"> M{next.month}</small>}
      </span>
    </div>
  );
}

interface Row {
  label: string;
  value: number;
  tone?: 'minus' | 'plus';
}

function rowsFor(d: BillEventDetail): Row[] {
  if (d.kind === 'vat') {
    return [
      {
        label: `Sales in ${d.firstMonth === d.lastMonth ? `month ${d.firstMonth}` : `months ${d.firstMonth}–${d.lastMonth}`}, VAT included`,
        value: d.sales,
      },
      { label: 'VAT in those prices: a sixth', value: d.amount },
    ];
  }
  const rows: Row[] = [{ label: `Year ${d.period} taxable profit`, value: d.profit }];
  if (d.lossesUsed > 0) {
    rows.push({
      label:
        d.lossesLeft >= 1
          ? `Earlier losses set against it: at most half the profit (${gbp(d.lossesLeft)} carries on)`
          : 'Earlier losses set against it',
      value: -d.lossesUsed,
      tone: 'minus',
    });
  }
  rows.push({ label: `Tax at ${Math.round(PROFIT_TAX_RATE * 100)}%`, value: d.tax });
  if (d.onAccountDue > 0) {
    rows.push({
      label: `Payment on account: ${Math.round(PAYMENT_ON_ACCOUNT * 100)}% of next year, in advance`,
      value: d.onAccountDue,
      tone: 'plus',
    });
  }
  if (d.credit > 0) {
    rows.push({ label: 'Already paid in advance', value: -d.credit, tone: 'minus' });
  }
  return rows;
}

/** The big tax pop-up: what makes up the bill, and the bill against the cash in the bank. */
export function TaxBillDetail({ event }: { event: GameEvent }) {
  const d = readBillEvent(event);
  const amount = d.amount;
  const cash = Math.max(0, d.cash);
  const rows = rowsFor(d);
  const scale = Math.max(amount, cash, 1);
  const shortBy = amount - cash;
  const plan = event.kind === 'taxPlan' ? d.plan : null;
  return (
    <div className="tax-bill">
      <table className="tax-breakdown">
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={r.tone ?? ''}>
              <td>{r.label}</td>
              <td>{gbp(r.value)}</td>
            </tr>
          ))}
          <tr className="total">
            <td>
              {plan
                ? 'Bill you could not pay'
                : `Due at the ${endOfMonth(d.dueMonth, event.month)}`}
            </td>
            <td>{gbp(amount)}</td>
          </tr>
        </tbody>
      </table>
      {plan ? (
        <div className="tax-plan" aria-label="Payment plan instalments">
          {Array.from({ length: plan.months }, (_, i) => (
            <motion.div
              key={i}
              className="tax-plan-step"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 + i * 0.15 }}
            >
              <span>Month {plan.firstMonth + i}</span>
              <strong>{gbp(plan.instalment)}</strong>
            </motion.div>
          ))}
        </div>
      ) : (
        <div className="tax-vs" aria-label={`Bill ${gbp(amount)} against cash ${gbp(cash)}`}>
          {[
            { key: 'bill', label: 'The bill', value: amount },
            { key: 'cash', label: 'Cash now', value: cash },
          ].map((b, i) => (
            <div key={b.key} className={`tax-vs-row ${b.key}`}>
              <span className="tax-vs-label">{b.label}</span>
              <div className="tax-vs-track">
                <motion.div
                  className="tax-vs-bar"
                  initial={{ width: 0 }}
                  animate={{ width: `${(b.value / scale) * 100}%` }}
                  transition={{ delay: 0.15 + i * 0.25, duration: 0.8, ease: 'easeOut' }}
                />
              </div>
              <span className="tax-vs-value">{gbpK(b.value)}</span>
            </div>
          ))}
          <p className={`tax-vs-note ${shortBy > 0 ? 'short' : ''}`}>
            {shortBy > 0
              ? `Short by ${gbp(shortBy)}. Find it by month ${d.dueMonth}. The tax office offers a payment plan only once.`
              : `Covered, with ${gbp(-shortBy)} to spare. Hold on to it.`}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Surviving a big tax bill: the bill comes out of the cash before your eyes, a PAID stamp
 * lands, and what is left is yours to keep building with.
 */
export function TaxPaidDetail({ event }: { event: GameEvent }) {
  const d = readBillEvent(event);
  const after = Math.max(0, d.cash);
  const before = after + d.amount;
  const scale = Math.max(before, 1);
  return (
    <div className="tax-paid" aria-label={`Paid ${gbp(d.amount)}. ${gbp(after)} left in the bank.`}>
      <div className="tax-paid-track" aria-hidden="true">
        <motion.div
          className="tax-paid-cash"
          initial={{ width: `${(before / scale) * 100}%` }}
          animate={{ width: `${(after / scale) * 100}%` }}
          transition={{ delay: 0.4, duration: 1, ease: 'easeInOut' }}
        />
        <motion.div
          className="tax-paid-bill"
          initial={{
            left: `${(after / scale) * 100}%`,
            width: `${(d.amount / scale) * 100}%`,
            opacity: 1,
          }}
          animate={{ opacity: 0.25 }}
          transition={{ delay: 0.4, duration: 1 }}
        >
          <span>{gbpK(d.amount)}</span>
        </motion.div>
      </div>
      <div className="tax-paid-figures">
        <span>
          Before <strong>{gbpK(before)}</strong>
        </span>
        <span>
          Left <strong>{gbpK(after)}</strong>
        </span>
      </div>
      <motion.div
        className="tax-paid-stamp"
        initial={{ scale: 2.4, rotate: -24, opacity: 0 }}
        animate={{ scale: 1, rotate: -8, opacity: 1 }}
        transition={{ delay: 1.3, type: 'spring', stiffness: 260, damping: 14 }}
      >
        Paid
      </motion.div>
      <p className="tax-paid-note">
        {d.kind === 'profit'
          ? `Year ${d.period} is behind you. Plenty of profitable companies never get this far.`
          : 'Settled.'}
      </p>
    </div>
  );
}
