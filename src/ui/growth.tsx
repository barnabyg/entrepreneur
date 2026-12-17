import { motion } from 'motion/react';
import type { GameEvent } from '../engine/state';
import { gbp, num, pct } from './format';
import { pence } from '../engine/upgrade';
import './growth.css';

/** Highest uplift the range bar shows. */
const SCALE = 0.3;
const at = (share: number) => `${(Math.min(SCALE, Math.max(0, share)) / SCALE) * 100}%`;

/** The uplift range as a bar from 0% to 30%, with the real result once it is known. */
function UpliftRange({ d, actual }: { d: GameEvent['data']; actual?: number }) {
  const lo = d.upliftLow ?? 0;
  const mid = d.upliftMid ?? 0;
  const hi = d.upliftHigh ?? 0;
  return (
    <div
      className="growth-range"
      aria-label={`9 in 10 chance customers pay ${pct(lo)} to ${pct(hi)} more`}
    >
      <span className="growth-label">How much more customers would pay</span>
      <div className="growth-track">
        <motion.div
          className="growth-band"
          style={{ left: at(lo), width: `calc(${at(hi)} - ${at(lo)})`, transformOrigin: 'left' }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
        />
        <span
          className="growth-mid"
          style={{ left: at(mid) }}
          title={`Middle estimate ${pct(mid)}`}
        />
        {actual !== undefined && (
          <motion.span
            className="growth-actual"
            style={{ left: at(actual) }}
            initial={{ opacity: 0, y: -14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6, type: 'spring', stiffness: 300, damping: 18 }}
          >
            {pct(actual)}
          </motion.span>
        )}
      </div>
      <div className="growth-ticks">
        <span>0%</span>
        <span>
          9 in 10: {pct(lo)} to {pct(hi)}, middle {pct(mid)}
        </span>
        <span>{pct(SCALE)}</span>
      </div>
    </div>
  );
}

export function UpgradeDetail({ event }: { event: GameEvent }) {
  const d = event.data;
  const breakEven = d.breakEvenUnits ?? Infinity;
  const sales = d.recentSales ?? 0;
  const left = d.monthsToSell ?? 0;
  return (
    <div className="growth-detail">
      <UpliftRange d={d} />
      <div className="growth-facts">
        <div className="panel-soft dark">
          <span className="label">Up front</span>
          <strong>{gbp(d.cost ?? 0)}</strong>
          <span>Ready in {num(d.months ?? 0)} months</span>
        </div>
        <div className="panel-soft">
          <span className="label">Per unit, middle estimate</span>
          <strong>+{pence(d.gainPerUnit ?? 0)}</strong>
          <span>
            if your price rises with it, after VAT and {pence(d.extraUnitCost ?? 0)} more factory
            cost
          </span>
        </div>
        <div className="panel-soft">
          <span className="label">Pays back after</span>
          <strong>{Number.isFinite(breakEven) ? `${num(breakEven)} units` : 'never'}</strong>
          <span>
            You sell about {num(sales)} a month, with {num(left)} months left once it is ready.
          </span>
        </div>
      </div>
    </div>
  );
}

export function UpgradeReadyDetail({ event }: { event: GameEvent }) {
  const d = event.data;
  return (
    <div className="growth-detail">
      <UpliftRange d={d} actual={d.uplift ?? 0} />
      <span className="hint">
        Customers now value it about {pct(d.uplift ?? 0)} higher. New estimate of the price most
        people will pay: {gbp(d.wtp ?? 0)}.
      </span>
    </div>
  );
}

export function HelperDetail({ event }: { event: GameEvent }) {
  const d = event.data;
  const cost = d.monthlyCost ?? 0;
  const mid = (d.extraUnits ?? 0) * (d.margin ?? 0);
  // The estimate scales with the market size, so it is as uncertain as that is.
  const spread = Math.exp(1.645 * (d.marketSigma ?? 0));
  const lo = mid / spread;
  const hi = mid * spread;
  const scale = Math.max(hi, cost) * 1.1 || 1;
  const x = (v: number) => `${(Math.max(0, v) / scale) * 100}%`;
  return (
    <div className="growth-detail">
      <div
        className="growth-range"
        aria-label={`Extra margin a month ${gbp(lo)} to ${gbp(hi)} against a cost of ${gbp(cost)}`}
      >
        <span className="growth-label">Extra margin a month he might bring, against his cost</span>
        <div className="growth-track">
          <motion.div
            className="growth-band"
            style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})`, transformOrigin: 'left' }}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
          />
          <span className="growth-mid" style={{ left: x(mid) }} />
          <span className="growth-cost" style={{ left: x(cost) }}>
            {gbp(cost)}
          </span>
        </div>
        <div className="growth-ticks">
          <span>£0</span>
          <span>
            9 in 10 on your market estimate: {gbp(lo)} to {gbp(hi)}
          </span>
          <span>{gbp(scale)}</span>
        </div>
      </div>
      <div className="growth-facts">
        <div className="panel-soft dark">
          <span className="label">Every month</span>
          <strong>{gbp(cost)}</strong>
          <span>Salary, employer NI and pension</span>
        </div>
        <div className="panel-soft">
          <span className="label">Needs to bring</span>
          <strong>
            {Number.isFinite(d.breakEvenUnits ?? Infinity)
              ? `${num(d.breakEvenUnits ?? 0)} sales a month`
              : 'more than he can'}
          </strong>
          <span>at {gbp(d.margin ?? 0)} margin each, to cover his cost</span>
        </div>
        <div className="panel-soft">
          <span className="label">Your shop now</span>
          <strong>{num(d.recentSales ?? 0)} a month</strong>
          <span>about {num(d.organic ?? 0)} of them find you without ads, on your estimates</span>
        </div>
      </div>
    </div>
  );
}
