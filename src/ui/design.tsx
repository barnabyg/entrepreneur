import { motion } from 'motion/react';
import { useState } from 'react';
import {
  canChooseMaterial,
  chosenMaterial,
  materialChoiceCost,
  materialOutlook,
} from '../engine/design';
import { confidence, range90, type Estimate } from '../engine/knowledge';
import { chosenMethod, toolingName, toolingReady } from '../engine/manufacturing';
import { productById, type DesignFact, type MaterialDef } from '../engine/products';
import type { GameState } from '../engine/state';
import { eur, formatFact } from './format';
import { Modal } from './modals';
import { ProductArt } from './widgets';

const EFFECT_ROWS: { fact: DesignFact; label: string; good: 'low' | 'high' }[] = [
  { fact: 'unitCost', label: 'Factory cost', good: 'low' },
  { fact: 'defect', label: 'Units that break', good: 'low' },
  { fact: 'wtp', label: 'People will pay', good: 'high' },
  { fact: 'shipping', label: 'Shipping per unit', good: 'low' },
];

function formatEffect(fact: DesignFact, v: number): string {
  return fact === 'shipping' ? `€${v.toFixed(2)}` : formatFact(fact, v);
}

function rangeText(fact: DesignFact, e: Estimate): string {
  const [lo, hi] = range90(e);
  if (e.sigma === 0) return formatEffect(fact, e.median);
  return `${formatEffect(fact, lo)}–${formatEffect(fact, hi)}`;
}

/** The product drawn in a material: a swatch of the finish behind the line drawing. */
export function MaterialArt({
  productId,
  material,
  size = 96,
}: {
  productId: string;
  material: MaterialDef;
  size?: number;
}) {
  return (
    <span
      className={`material-art finish-${material.finish}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <ProductArt id={productId} size={size * 0.72} />
    </span>
  );
}

function MaterialCard({
  state,
  material,
  selected,
  current,
  onSelect,
}: {
  state: GameState;
  material: MaterialDef;
  selected: boolean;
  current: boolean;
  onSelect: () => void;
}) {
  const outlook = materialOutlook(state, material.id);
  const product = productById(state.productId);
  return (
    <motion.button
      type="button"
      layout
      className={`material-card ${selected ? 'selected' : ''}`}
      aria-pressed={selected}
      aria-label={`${material.name}: ${material.blurb}`}
      onClick={onSelect}
      whileHover={{ y: -3 }}
    >
      <div className="material-card-top">
        <MaterialArt productId={state.productId} material={material} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <strong>{material.name}</strong>
          {current && <span className="material-badge">Current</span>}
        </div>
      </div>
      <span className="hint">{material.blurb}</span>
      <dl className="effect-list">
        {EFFECT_ROWS.map(({ fact, label, good }) => {
          const shift = material.effects[fact].median;
          const better = good === 'low' ? shift < 0.97 : shift > 1.03;
          const worse = good === 'low' ? shift > 1.03 : shift < 0.97;
          const arrow = shift > 1.03 ? '▲' : shift < 0.97 ? '▼' : '•';
          return (
            <div key={fact} className="effect-row">
              <dt>{label}</dt>
              <dd>
                <span className={`effect-shift ${better ? 'good' : worse ? 'bad' : ''}`}>
                  {arrow}
                </span>
                {rangeText(fact, outlook[fact])}
              </dd>
            </div>
          );
        })}
      </dl>
      <span className="hint" style={{ fontSize: 12 }}>
        Ranges hold the truth 9 times in 10. Base {product.name.split(' ')[0]} shipping{' '}
        {eur(product.shippingPerUnit)}.
      </span>
    </motion.button>
  );
}

export function DesignModal({
  state,
  onChoose,
  onClose,
}: {
  state: GameState;
  onChoose: (materialId: string) => void;
  onClose: () => void;
}) {
  const product = productById(state.productId);
  const current = state.design.material;
  const [pick, setPick] = useState<string>(current ?? product.materials[0]?.id ?? '');
  const picked = product.materials.find((m) => m.id === pick);
  const block = canChooseMaterial(state, pick);
  const { cost, months } = materialChoiceCost(state);
  const changing = current !== null;

  return (
    <Modal label="Choose a material">
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="kicker">{changing ? 'CHANGE MATERIAL' : 'DESIGN'}</span>
          <h1>What is it made of?</h1>
          <span style={{ color: 'var(--night-text)', maxWidth: 600 }}>
            The material sets what each unit costs, how many break, what people will pay and what
            the courier charges. These are estimates: the prototype shows the truth for the one you
            pick.
          </span>
        </div>
      </div>
      <div className="modal-body">
        <div className="material-grid" role="group" aria-label="Materials">
          {product.materials.map((m) => (
            <MaterialCard
              key={m.id}
              state={state}
              material={m}
              selected={m.id === pick}
              current={m.id === current}
              onSelect={() => {
                setPick(m.id);
              }}
            />
          ))}
        </div>
        <div className="panel-soft dark">
          <span className="label" style={{ color: 'var(--night-text)' }}>
            {cost > 0 ? 'Changing now' : 'Choosing now'}
          </span>
          <span>
            {cost > 0
              ? `The prototype is rebuilt in the new material: ${eur(cost)} and ${months} months. What you learned from the old prototype no longer applies.`
              : 'Free before the prototype. Once the prototype is built, a change means rebuilding it.'}
          </span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-big" onClick={onClose}>
            {changing ? 'Keep current' : 'Not yet'}
          </button>
          <button
            type="button"
            className="btn btn-big btn-primary"
            disabled={block !== null}
            title={block ?? undefined}
            onClick={() => {
              onChoose(pick);
            }}
          >
            {picked
              ? cost > 0
                ? `Switch to ${picked.name.toLowerCase()} · ${eur(cost)}`
                : `Make it in ${picked.name.toLowerCase()}`
              : 'Choose'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Roadmap body for the Design stage. */
export function DesignStage({ state, onOpen }: { state: GameState; onOpen: () => void }) {
  const material = chosenMaterial(state);
  if (!material) {
    return (
      <button type="button" className="btn btn-dark btn-small" onClick={onOpen}>
        Choose a material…
      </button>
    );
  }
  const canChange = state.prototype.status === 'done' && state.stats.unitsOrdered === 0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
      <span className="hint">Made of {material.name.toLowerCase()}.</span>
      {state.prototype.status === 'none' && (
        <button type="button" className="btn btn-small" onClick={onOpen}>
          Rethink material…
        </button>
      )}
      {canChange && (
        <button type="button" className="btn btn-small" onClick={onOpen}>
          Change material…
        </button>
      )}
    </div>
  );
}

const LEVEL_TEXT = { guess: 'Guess', rough: 'Rough idea', solid: 'Fairly sure' } as const;

/** The chosen design at a glance: material, method, costs, risks, lead time and tooling. */
export function SpecSheet({
  state,
  onOpen,
  onMethod,
}: {
  state: GameState;
  onOpen: () => void;
  onMethod: () => void;
}) {
  const material = chosenMaterial(state);
  const method = chosenMethod(state);
  const t = state.design.tooling;
  const tooling = !method
    ? '—'
    : method.toolingCost === 0
      ? 'None needed'
      : toolingReady(state)
        ? `${capitalise(toolingName(method))} ready`
        : t.method === method.id && t.status === 'building'
          ? `Ready end of month ${t.readyMonth}`
          : `${eur(method.toolingCost)} to pay`;
  const k = state.knowledge;
  return (
    <section className="card spec-sheet" aria-label="Spec sheet">
      <div className="card-head">
        <h2>Spec sheet</h2>
        <span className="hint">Your design</span>
      </div>
      {material ? (
        <>
          <motion.div
            key={material.id}
            className="spec-hero"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 22 }}
          >
            <MaterialArt productId={state.productId} material={material} size={64} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span className="spec-label">Material</span>
              <strong>{material.name}</strong>
            </div>
          </motion.div>
          <dl className="effect-list">
            <div className="effect-row">
              <dt>Factory cost</dt>
              <dd>
                {rangeText('unitCost', k.unitCost)}{' '}
                <span className={`tag-${confidence(k.unitCost)}`}>
                  {LEVEL_TEXT[confidence(k.unitCost)]}
                </span>
              </dd>
            </div>
            <div className="effect-row">
              <dt>Defect risk</dt>
              <dd>
                {rangeText('defect', k.defect)}{' '}
                <span className={`tag-${confidence(k.defect)}`}>
                  {LEVEL_TEXT[confidence(k.defect)]}
                </span>
              </dd>
            </div>
            <div className="effect-row">
              <dt>Shipping</dt>
              <dd>€{state.ops.shippingPerUnit.toFixed(2)} a unit</dd>
            </div>
            <div className="effect-row">
              <dt>Method</dt>
              <dd>
                <button type="button" className="spec-link" onClick={onMethod}>
                  {method ? method.name : 'Not decided'}
                </button>
              </dd>
            </div>
            <div className="effect-row">
              <dt>Lead time</dt>
              <dd>
                {method ? `${method.leadTime} month${method.leadTime === 1 ? '' : 's'}` : '—'}
              </dd>
            </div>
            <div className="effect-row">
              <dt>Tooling</dt>
              <dd>{tooling}</dd>
            </div>
            <div className="effect-row">
              <dt>Prototype</dt>
              <dd>
                {state.prototype.status === 'done'
                  ? state.design.iterations > 0
                    ? 'Built, refined'
                    : 'Built'
                  : state.prototype.status === 'building'
                    ? `Ready end of month ${state.prototype.readyMonth}`
                    : 'Not started'}
              </dd>
            </div>
          </dl>
        </>
      ) : (
        <button type="button" className="spec-empty" onClick={onOpen}>
          No design yet. Choose what it is made of.
        </button>
      )}
    </section>
  );
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
