import { motion } from 'motion/react';
import type { GameEvent } from '../engine/state';
import { endOfMonth, gbp, num, pct, pence } from './format';
import './growth.css';

/** Highest uplift the range bar shows. */
const SCALE = 0.3;
const at = (share: number) => `${(Math.min(SCALE, Math.max(0, share)) / SCALE) * 100}%`;

/** What the first buyers say, as a 90% range and a middle figure. */
interface Found {
  low: number;
  mid: number;
  high: number;
}

/** The uplift range as a bar from 0% to 30%, with the first buyers' reading once it is known. */
function UpliftRange({ d, found }: { d: GameEvent['data']; found?: Found }) {
  const lo = d.upliftLow ?? 0;
  const mid = d.upliftMid ?? 0;
  const hi = d.upliftHigh ?? 0;
  return (
    <div
      className="growth-range"
      aria-label={
        found
          ? `Early buyers: about ${pct(found.mid)} more, 9 in 10 between ${pct(found.low)} and ${pct(found.high)}`
          : `9 in 10 chance customers pay ${pct(lo)} to ${pct(hi)} more`
      }
    >
      <span className="growth-label">How much more customers would pay</span>
      <div className="growth-track">
        <motion.div
          className={`growth-band ${found ? 'before' : ''}`}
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
        {found && (
          <>
            <motion.div
              className="growth-band found"
              style={{
                left: at(found.low),
                width: `calc(${at(found.high)} - ${at(found.low)})`,
                transformOrigin: 'center',
              }}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ delay: 0.4, duration: 0.5, ease: 'easeOut' }}
            />
            <motion.span
              className="growth-actual"
              style={{ left: at(found.mid) }}
              initial={{ opacity: 0, y: -14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.6, type: 'spring', stiffness: 300, damping: 18 }}
            >
              about {pct(found.mid)}
            </motion.span>
          </>
        )}
      </div>
      <div className="growth-ticks">
        <span>0%</span>
        <span>
          {found
            ? `Early buyers, 9 in 10: ${pct(found.low)} to ${pct(found.high)} (you expected ${pct(lo)} to ${pct(hi)})`
            : `9 in 10: ${pct(lo)} to ${pct(hi)}, middle ${pct(mid)}`}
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
          {/* Accepted in the month it is offered, it is ready `months` later, that month included. */}
          <span>Ready at the {endOfMonth(event.month + (d.months ?? 1) - 1, event.month)}</span>
        </div>
        <div className="panel-soft">
          <span className="label">Per unit, middle estimate</span>
          <strong>+{pence(d.gainPerUnit ?? 0)}</strong>
          <span>
            if you raise your price {pence(d.priceRise ?? 0)} ({pct(d.priceShare ?? 0)} of the{' '}
            {pct(d.upliftMid ?? 0)} more people would pay), after VAT, returns and{' '}
            {pence(d.extraUnitCost ?? 0)} more factory cost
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
  const found = {
    low: d.upliftEstimateLow ?? 0,
    mid: d.upliftEstimate ?? 0,
    high: d.upliftEstimateHigh ?? 0,
  };
  return (
    <div className="growth-detail">
      <UpliftRange d={d} found={found} />
      <span className="hint">
        The first month's buyers say they value it about {pct(found.mid)} higher, 9 times in 10
        between {pct(found.low)} and {pct(found.high)}. New estimate of the price most people will
        pay: {gbp(d.wtp ?? 0)}.
      </span>
    </div>
  );
}

/** A 90% range of extra margin a month, with its middle, against a monthly cost marker. */
function MarginVsCost({
  label,
  lo,
  mid,
  hi,
  cost,
}: {
  label: string;
  lo: number;
  mid: number;
  hi: number;
  cost: number;
}) {
  const scale = Math.max(hi, cost) * 1.1 || 1;
  const x = (v: number) => `${(Math.max(0, v) / scale) * 100}%`;
  return (
    <div
      className="growth-range"
      aria-label={`Extra margin a month ${gbp(lo)} to ${gbp(hi)} against a cost of ${gbp(cost)}`}
    >
      <span className="growth-label">{label}</span>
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
  );
}

export function HelperDetail({ event }: { event: GameEvent }) {
  const d = event.data;
  const cost = d.monthlyCost ?? 0;
  const mid = (d.extraUnits ?? 0) * (d.margin ?? 0);
  return (
    <div className="growth-detail">
      <MarginVsCost
        label="Extra margin a month he might bring, against his cost"
        lo={d.extraMarginLow ?? mid}
        mid={mid}
        hi={d.extraMarginHigh ?? mid}
        cost={cost}
      />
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

export function MarketplaceDetail({ event }: { event: GameEvent }) {
  const d = event.data;
  const fees = d.fees ?? 0;
  const mid = d.extraMargin ?? 0;
  const net = d.net ?? 0;
  const payback = d.paybackMonths ?? Infinity;
  return (
    <div className="growth-detail">
      <MarginVsCost
        label="Extra margin a month from new shoppers, against the fees"
        lo={d.extraMarginLow ?? mid}
        mid={mid}
        hi={d.extraMarginHigh ?? mid}
        cost={fees}
      />
      <div className="growth-facts">
        <div className="panel-soft">
          <span className="label">New shoppers</span>
          <strong>+{num(d.extraUnits ?? 0)} a month</strong>
          <span>
            {pct(d.reach ?? 0)} more than the {num(d.organic ?? 0)} who find you without ads now, at{' '}
            {gbp(d.margin ?? 0)} margin each
          </span>
        </div>
        <div className="panel-soft dark">
          <span className="label">Fees every month</span>
          <strong>{gbp(fees)}</strong>
          <span>
            {pct(d.feeRate ?? 0)} of the price on {pct(d.share ?? 0)} of about{' '}
            {num(d.webUnits ?? 0)} online sales, old buyers included: {pence(d.feePerSale ?? 0)} a
            sale
          </span>
        </div>
        <div className="panel-soft">
          <span className="label">On your estimates</span>
          <strong>{net >= 0 ? `+${gbp(net)} a month` : `−${gbp(-net)} a month`}</strong>
          <span>
            {Number.isFinite(payback)
              ? `Pays back the ${gbp(d.setup ?? 0)} setup in about ${num(Math.ceil(payback))} months, with ${num(d.monthsLeft ?? 0)} left. `
              : `Never pays back the ${gbp(d.setup ?? 0)} setup at today's price and ads. `}
            The more of your sales come from ads, the more of the fee falls on buyers you had
            anyway.
          </span>
        </div>
      </div>
    </div>
  );
}
