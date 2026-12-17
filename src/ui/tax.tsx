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
import { eur, eurK } from './format';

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
        `${e.label}${e.estimated ? ' (estimate)' : ''} ${eur(e.amount)} in month ${e.month}${e.status === 'paid' ? ', paid' : ''}`,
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
      <div className="tax-track">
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
              title={`${e.count > 1 ? `${e.count} × ` : ''}${e.label}: ${eur(e.amount)} from month ${e.month}`}
            >
              <span className="tax-pin-amount">
                {e.status === 'paid' ? '✓ ' : ''}
                {e.estimated ? '~' : ''}
                {e.count > 1 ? `${e.count}× ` : ''}
                {eurK(Math.abs(e.amount))}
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
    <div className="stat" title="The next tax payment the tax office expects">
      <span className="stat-label">Next tax</span>
      <span className={`stat-value ${short ? 'warn' : ''}`}>
        {next ? `${next.estimated ? '~' : ''}${eurK(next.amount)}` : '—'}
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

function vatRows(d: Record<string, number>): Row[] {
  return [
    {
      label: `Sales in months ${d.vatFrom ?? ''}–${d.vatTo ?? ''}, VAT included`,
      value: d.sales ?? 0,
    },
    { label: 'VAT in those prices: a sixth', value: d.amount ?? 0 },
  ];
}

function profitRows(d: Record<string, number>): Row[] {
  const rows: Row[] = [{ label: `Year ${d.period ?? 1} taxable profit`, value: d.profit ?? 0 }];
  if ((d.lossesUsed ?? 0) > 0) {
    rows.push({
      label: 'Earlier losses set against it',
      value: -(d.lossesUsed ?? 0),
      tone: 'minus',
    });
  }
  rows.push({ label: `Tax at ${Math.round(PROFIT_TAX_RATE * 100)}%`, value: d.tax ?? 0 });
  if ((d.onAccountDue ?? 0) > 0) {
    rows.push({
      label: `Payment on account: ${Math.round(PAYMENT_ON_ACCOUNT * 100)}% of next year, in advance`,
      value: d.onAccountDue ?? 0,
      tone: 'plus',
    });
  }
  if ((d.credit ?? 0) > 0) {
    rows.push({ label: 'Already paid in advance', value: -(d.credit ?? 0), tone: 'minus' });
  }
  return rows;
}

/** The big tax pop-up: what makes up the bill, and the bill against the cash in the bank. */
export function TaxBillDetail({ event }: { event: GameEvent }) {
  const d = event.data;
  const amount = d.amount ?? 0;
  const cash = Math.max(0, d.cash ?? 0);
  const rows = d.vat === 1 ? vatRows(d) : profitRows(d);
  const scale = Math.max(amount, cash, 1);
  const shortBy = amount - cash;
  const instalment = d.instalment ?? 0;
  const firstMonth = d.firstMonth ?? 0;
  const plan = event.kind === 'taxPlan' && instalment > 0;
  return (
    <div className="tax-bill">
      <table className="tax-breakdown">
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={r.tone ?? ''}>
              <td>{r.label}</td>
              <td>{eur(r.value)}</td>
            </tr>
          ))}
          <tr className="total">
            <td>{plan ? 'Bill you could not pay' : `Due in month ${d.dueMonth ?? ''}`}</td>
            <td>{eur(amount)}</td>
          </tr>
        </tbody>
      </table>
      {plan ? (
        <div className="tax-plan" aria-label="Payment plan instalments">
          {Array.from({ length: d.months ?? 0 }, (_, i) => (
            <motion.div
              key={i}
              className="tax-plan-step"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 + i * 0.15 }}
            >
              <span>Month {firstMonth + i}</span>
              <strong>{eur(instalment)}</strong>
            </motion.div>
          ))}
        </div>
      ) : (
        <div className="tax-vs" aria-label={`Bill ${eur(amount)} against cash ${eur(cash)}`}>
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
              <span className="tax-vs-value">{eurK(b.value)}</span>
            </div>
          ))}
          <p className={`tax-vs-note ${shortBy > 0 ? 'short' : ''}`}>
            {shortBy > 0
              ? `Short by ${eur(shortBy)}. Find it by month ${d.dueMonth ?? ''}. The tax office offers a payment plan only once.`
              : `Covered, with ${eur(-shortBy)} to spare. Hold on to it.`}
          </p>
        </div>
      )}
    </div>
  );
}
