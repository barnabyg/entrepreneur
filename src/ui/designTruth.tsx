import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { bestOption, designTruth, type DesignOption } from '../engine/designTruth';
import { productById } from '../engine/products';
import type { GameState } from '../engine/state';
import { barFraction } from './chartMath';
import { MaterialArt } from './design';
import { gbp, formatFact, prefersReducedMotion } from './format';

function OptionTable({
  title,
  options,
  showTooling,
  art,
}: {
  title: string;
  options: DesignOption[];
  showTooling: boolean;
  art?: (id: string) => ReactNode;
}) {
  const top = bestOption(options);
  const still = prefersReducedMotion();
  const span = Math.max(1, ...options.map((o) => Math.abs(o.margin)));
  return (
    <table className="design-truth">
      <thead>
        <tr>
          <th scope="col">{title}</th>
          <th scope="col">Factory cost</th>
          <th scope="col">Units that break</th>
          <th scope="col">People pay</th>
          {showTooling && <th scope="col">Tooling</th>}
          <th scope="col" className="margin-col">
            True profit per unit
          </th>
        </tr>
      </thead>
      <tbody>
        {options.map((o, i) => {
          // Half the bar each side of zero: the largest margin, profit or loss, reaches an end.
          const width = barFraction(o.margin, span) * 50;
          return (
            <tr key={o.id} className={o.chosen ? 'chosen' : undefined}>
              <th scope="row">
                <span className="design-truth-name">
                  {art?.(o.id)}
                  <span>
                    {o.name}
                    {o.chosen && <span className="tag-solid design-truth-tag">Your choice</span>}
                    {o.id === top?.id && !o.chosen && (
                      <span className="tag-rough design-truth-tag">Best</span>
                    )}
                  </span>
                </span>
              </th>
              <td>{formatFact('unitCost', o.unitCost)}</td>
              <td>{formatFact('defect', o.defect)}</td>
              <td>{formatFact('wtp', o.wtp)}</td>
              {showTooling && <td>{o.tooling > 0 ? gbp(o.tooling) : 'None'}</td>}
              <td className="margin-col">
                <div className="margin-cell">
                  <div className="margin-bar" aria-hidden="true">
                    {/* Plain CSS width, animated by scaleX: a width animation from 0 to a
                        percentage is measured in pixels mid-layout and lands on the wrong
                        length. */}
                    <motion.span
                      className={o.margin >= 0 ? 'pos' : 'neg'}
                      style={{ width: `${width}%` }}
                      initial={still ? false : { scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ delay: 0.1 * i, duration: 0.6 }}
                    />
                  </div>
                  <strong>{gbp(o.margin)}</strong>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** End-of-run reveal: the chosen design's true numbers next to every alternative. */
export function DesignTruthCard({ state }: { state: GameState }) {
  const truth = designTruth(state);
  const product = productById(state.productId);
  if (state.design.material === null) return null;
  return (
    <section className="card" style={{ color: 'var(--ink)' }}>
      <div className="card-head">
        <h2>Your design against the truth</h2>
        <span className="hint">
          True profit per unit: what people would pay, less factory cost, breakages, shipping and
          tooling spread over the units you sold.
        </span>
      </div>
      <OptionTable
        title="Material"
        options={truth.materials}
        showTooling={false}
        art={(id) => {
          const material = product.materials.find((m) => m.id === id);
          return material ? (
            <MaterialArt productId={state.productId} material={material} size={36} />
          ) : null;
        }}
      />
      {truth.methods.length > 0 && (
        <OptionTable title="How it was made" options={truth.methods} showTooling />
      )}
    </section>
  );
}
