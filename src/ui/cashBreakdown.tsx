import { useState } from 'react';
import {
  CASH_LABELS,
  CASH_NOTES,
  cashMonth,
  cashTotals,
  lastMonthSummary,
  type CashMonth,
} from '../engine/cashflow';
import type { GameState } from '../engine/state';
import { gbp, gbpK } from './format';
import './cashBreakdown.css';

const signed = (n: number) => `${n > 0 ? '+' : ''}${gbp(n)}`;

/**
 * The folded breakdown's one line: last month's money in, out and running costs, from the
 * same filed month as the breakdown. Nothing before the first month is played.
 */
export function CashSummary({ state }: { state: GameState }) {
  const m = lastMonthSummary(state);
  if (!m) return null;
  return (
    <>
      Month {m.month}: in {gbp(m.in)} · out {gbp(m.out)} · {CASH_LABELS.overhead.toLowerCase()}{' '}
      {gbp(m.runningCosts)}
    </>
  );
}

/**
 * Where last month's cash went: a waterfall from opening to closing cash, one row per named
 * flow, and a strip of every month played to look back at earlier ones.
 */
export function CashBreakdown({ state }: { state: GameState }) {
  const months = state.cashbook.months;
  const latest = months.at(-1)?.month ?? null;
  // A pick holds until the next month is played; then the new month shows.
  const [pick, setPick] = useState<{ month: number; latest: number | null } | null>(null);
  const shown = pick?.latest === latest ? pick.month : latest;
  const month = shown === null ? null : cashMonth(state, shown);
  if (!month) {
    return (
      <div className="cash-breakdown">
        <span className="hint">
          After each month, every pound in and out of the bank shows here.
        </span>
      </div>
    );
  }
  const net = month.closing - month.opening;
  const totals = cashTotals(month);
  return (
    <div className="cash-breakdown" aria-label={`Cash breakdown for month ${month.month}`}>
      <div className="cash-breakdown-head">
        <strong>
          Month {month.month}: {gbp(month.opening)} → {gbp(month.closing)}{' '}
          <span className={net < 0 ? 'out' : 'in'}>({signed(net)})</span>
        </strong>
        <span className="hint">
          In {gbp(totals.in)} · out {gbp(totals.out)}
        </span>
      </div>
      <MonthStrip
        months={months}
        shown={month.month}
        onPick={(m) => {
          setPick({ month: m, latest });
        }}
      />
      <Waterfall month={month} />
    </div>
  );
}

function MonthStrip({
  months,
  shown,
  onPick,
}: {
  months: readonly CashMonth[];
  shown: number;
  onPick: (month: number) => void;
}) {
  const nets = months.map((m) => m.closing - m.opening);
  const peak = Math.max(1, ...nets.map(Math.abs));
  return (
    <div className="cash-strip" role="group" aria-label="Pick a month">
      {months.map((m, i) => {
        const n = nets[i] ?? 0;
        return (
          <button
            key={m.month}
            type="button"
            className={`cash-strip-month ${m.month === shown ? 'shown' : ''}`}
            aria-pressed={m.month === shown}
            aria-label={`Month ${m.month}: ${signed(n)}`}
            title={`Month ${m.month}: ${signed(n)}`}
            onClick={() => {
              onPick(m.month);
            }}
          >
            <span
              className={`cash-strip-bar ${n < 0 ? 'out' : 'in'}`}
              style={{ height: `${Math.max(2, (Math.abs(n) / peak) * 100)}%` }}
            />
          </button>
        );
      })}
    </div>
  );
}

interface Step {
  key: string;
  label: string;
  note?: string;
  from: number;
  to: number;
  kind: 'total' | 'in' | 'out';
  amount: number;
}

function Waterfall({ month }: { month: CashMonth }) {
  const steps: Step[] = [
    {
      key: 'opening',
      label: 'Cash at the start',
      from: 0,
      to: month.opening,
      kind: 'total',
      amount: month.opening,
    },
  ];
  let running = month.opening;
  for (const line of month.lines) {
    const note = CASH_NOTES[line.category];
    steps.push({
      key: line.category,
      label: CASH_LABELS[line.category],
      ...(note ? { note } : {}),
      from: running,
      to: running + line.amount,
      kind: line.amount < 0 ? 'out' : 'in',
      amount: line.amount,
    });
    running += line.amount;
  }
  steps.push({
    key: 'closing',
    label: 'Cash at the end',
    from: 0,
    to: month.closing,
    kind: 'total',
    amount: month.closing,
  });
  const values = steps.flatMap((s) => [s.from, s.to]);
  const lo = Math.min(0, ...values);
  const hi = Math.max(1, ...values);
  const x = (v: number) => ((v - lo) / (hi - lo)) * 100;
  return (
    <ol className="cash-waterfall">
      {steps.map((s) => {
        const left = x(Math.min(s.from, s.to));
        const width = Math.max(0.6, Math.abs(x(s.to) - x(s.from)));
        return (
          <li key={s.key} className={s.kind} title={s.note}>
            <span className="cash-label">{s.label}</span>
            <span className="cash-track">
              {lo < 0 && <span className="cash-zero" style={{ left: `${x(0)}%` }} />}
              <span className="cash-bar" style={{ left: `${left}%`, width: `${width}%` }} />
            </span>
            <span className="cash-amount">
              {s.kind === 'total' ? gbp(s.amount) : signed(s.amount)}
            </span>
          </li>
        );
      })}
      <li className="cash-axis" aria-hidden="true">
        <span />
        <span className="cash-track">
          <span style={{ left: 0 }}>{gbpK(lo)}</span>
          <span style={{ right: 0 }}>{gbpK(hi)}</span>
        </span>
        <span />
      </li>
    </ol>
  );
}
