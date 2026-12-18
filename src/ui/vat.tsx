import { motion } from 'motion/react';
import type { GameEvent } from '../engine/state';
import { barFraction } from './chartMath';
import { gbp, gbpK } from './format';

/** VAT's colour across the UI: the tax office's gold. */
export const VAT_COLOUR = '#8A6D1D';

/**
 * The VAT registration pop-up: the year's sales against the threshold, then both choices
 * as a split of one sale's price into "yours" and "the tax office's".
 */
export function VatChoiceDetail({ event }: { event: GameEvent }) {
  const d = event.data;
  const rate = d.rate ?? 0.2;
  const price = d.price ?? 0;
  const raised = d.raised ?? price;
  const sales = d.sales ?? 0;
  const threshold = d.threshold ?? 1;
  const options = [
    { key: 'absorb', label: `Keep ${gbp(price)}`, price },
    { key: 'raise', label: `Raise to ${gbp(raised)}`, price: raised },
  ];
  const scale = Math.max(raised, price, 1);
  // One scale for the bar and the marker: whichever is larger, the year's sales or the threshold.
  const salesScale = Math.max(sales, threshold);
  return (
    <div className="vat-choice">
      <div
        className="vat-threshold"
        aria-label={`Sales over the last year ${gbp(sales)}, threshold ${gbp(threshold)}`}
      >
        <span className="vat-threshold-label">Sales, last 12 months</span>
        <div className="vat-threshold-track">
          {/* The width is plain CSS and only scaleX animates: animating width from 0 to a
              percentage makes Motion measure the bar in pixels while the pop-up is still
              scaling in, and the bar then ends at that measured length, not its figure. */}
          <motion.div
            className="vat-threshold-bar"
            style={{ width: `${barFraction(sales, salesScale) * 100}%` }}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
          />
          <span
            className="vat-threshold-line"
            style={{ left: `${barFraction(threshold, salesScale) * 100}%` }}
            title={`Threshold ${gbp(threshold)}`}
          />
        </div>
        <span className="vat-threshold-value">
          {gbpK(sales)} / {gbpK(threshold)}
        </span>
      </div>
      {options.map((o, i) => {
        const vat = (o.price * rate) / (1 + rate);
        const yours = o.price - vat;
        return (
          <div key={o.key} className="vat-option">
            <span className="vat-option-label">{o.label}</span>
            <div
              className="vat-option-bar"
              style={{ width: `${(o.price / scale) * 100}%` }}
              aria-label={`${o.label}: ${gbp(yours)} yours, ${gbp(vat)} VAT`}
            >
              <motion.div
                className="vat-yours"
                initial={{ width: '100%' }}
                animate={{ width: `${(yours / o.price) * 100}%` }}
                transition={{ delay: 0.5 + i * 0.3, duration: 0.6, ease: 'easeOut' }}
              >
                {gbp(yours)} yours
              </motion.div>
              <div className="vat-slice" style={{ background: VAT_COLOUR }}>
                {gbp(vat)}
              </div>
            </div>
          </div>
        );
      })}
      <p className="hint">
        Raising the price keeps your money per sale, but fewer people buy. Keeping it keeps your
        customers, but a sixth of every sale is the tax office's.
      </p>
    </div>
  );
}
