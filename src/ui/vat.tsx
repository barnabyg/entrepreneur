import { motion } from 'motion/react';
import type { GameEvent } from '../engine/state';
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
  return (
    <div className="vat-choice">
      <div
        className="vat-threshold"
        aria-label={`Sales over the last year ${gbp(sales)}, threshold ${gbp(threshold)}`}
      >
        <span className="vat-threshold-label">Sales, last 12 months</span>
        <div className="vat-threshold-track">
          <motion.div
            className="vat-threshold-bar"
            initial={{ width: 0 }}
            animate={{ width: `${Math.min(100, (sales / Math.max(sales, threshold)) * 100)}%` }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
          />
          <span
            className="vat-threshold-line"
            style={{ left: `${(threshold / Math.max(sales, threshold)) * 100}%` }}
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
