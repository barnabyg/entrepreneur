import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  autoReorderBlock,
  COVER_CHOICES,
  monthsOfCover,
  setAutoReorder,
} from '../engine/autoReorder';
import { orderQuote } from '../engine/game';
import { recentSales } from '../engine/growth';
import { leadTime, orderSizes } from '../engine/manufacturing';
import { canSkip, skipAhead, type SkipResult } from '../engine/skipAhead';
import { isLaunched, type GameState } from '../engine/state';
import { gbp, num } from './format';
import { Modal } from './modals';
import type { Update } from './update';
import './growth.css';

/** Two small controls beside End month: auto-reorder settings and skip to the next decision. */
export function SkipControls({
  state,
  busy,
  update,
  onSkipped,
}: {
  state: GameState;
  busy: boolean;
  update: Update;
  onSkipped: (result: SkipResult) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!isLaunched(state)) return null;
  const auto = state.growth.autoReorder;
  const reason = canSkip(state);
  return (
    <div className="autopilot">
      <button
        type="button"
        className={`btn btn-ghost-light ${auto ? 'on' : ''}`}
        disabled={busy}
        title={
          auto
            ? `Auto-reorder ${num(auto.qty)} units when stock covers under ${String(auto.belowMonths)} months`
            : 'Auto-reorder is off'
        }
        onClick={() => {
          setOpen(true);
        }}
      >
        <span aria-hidden="true">⟳</span>
        <span className="autopilot-text">Reorder: {auto ? num(auto.qty) : 'off'}</span>
      </button>
      <button
        type="button"
        className="btn btn-ghost-light"
        disabled={busy || reason !== null}
        title={reason ?? 'Skip to the next decision: end months until something needs you'}
        onClick={() => {
          onSkipped(skipAhead(state));
        }}
      >
        <span aria-hidden="true">⏭</span>
        <span className="autopilot-text">Skip ahead</span>
      </button>
      {/* Portalled out of the dark header, so the dialog keeps the page's colours. */}
      {open &&
        createPortal(
          <AutoReorderModal
            state={state}
            onClose={() => {
              setOpen(false);
            }}
            onSave={(settings) => {
              update((g) => setAutoReorder(g, settings));
              setOpen(false);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

function AutoReorderModal({
  state,
  onClose,
  onSave,
}: {
  state: GameState;
  onClose: () => void;
  onSave: (settings: { qty: number; belowMonths: number } | null) => void;
}) {
  const sizes = orderSizes(state);
  const lastOrder = state.stats.unitsOrdered > 0 ? state.ops.orders.at(-1)?.qty : undefined;
  const current = state.growth.autoReorder;
  const [qty, setQty] = useState(current?.qty ?? lastOrder ?? sizes[0] ?? 0);
  const lead = leadTime(state);
  const [below, setBelow] = useState(current?.belowMonths ?? lead + 1);
  const sales = recentSales(state);
  const cover = monthsOfCover(state);
  const quote = qty > 0 ? orderQuote(state, qty) : null;
  const preview = autoReorderBlock({
    ...state,
    growth: { ...state.growth, autoReorder: { qty, belowMonths: below } },
  });
  return (
    <Modal label="Auto-reorder" narrow onClose={onClose}>
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="kicker">STANDING ORDER</span>
          <h1 style={{ fontSize: 30 }}>Auto-reorder</h1>
          <span style={{ color: 'var(--night-text)' }}>
            At the end of a month, if your stock and orders on the way cover fewer months of sales
            than you choose, the same batch is ordered again. It only orders when the cash covers
            the whole batch, deposit and balance, and still leaves the VAT you owe so far, every
            bill due before the batch lands and a month of running costs.
          </span>
        </div>
      </div>
      <div className="modal-body autopilot-form">
        <div>
          <h2 style={{ fontSize: 16 }}>Batch size</h2>
          <div className="pill-row" role="group" aria-label="Batch size">
            {sizes.map((size) => (
              <button
                key={size}
                type="button"
                className={`btn ${size === qty ? 'btn-dark' : ''}`}
                aria-pressed={size === qty}
                onClick={() => {
                  setQty(size);
                }}
              >
                {num(size)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <h2 style={{ fontSize: 16 }}>Reorder when stock covers fewer than</h2>
          <div className="pill-row" role="group" aria-label="Months of cover">
            {COVER_CHOICES.map((m) => (
              <button
                key={m}
                type="button"
                className={`btn ${m === below ? 'btn-dark' : ''}`}
                aria-pressed={m === below}
                onClick={() => {
                  setBelow(m);
                }}
              >
                {m} month{m === 1 ? '' : 's'}
              </button>
            ))}
          </div>
        </div>
        <div className="panel-soft good">
          <span className="label">What it would do now</span>
          <span>
            You sell about {num(sales)} a month and have{' '}
            {Number.isFinite(cover) ? `${cover.toFixed(1)} months` : 'plenty'} of cover. A batch
            takes {lead} month{lead === 1 ? '' : 's'} to arrive
            {quote ? ` and costs ${gbp(quote.total)} (${gbp(quote.deposit)} now)` : ''}.{' '}
            {preview === null ? 'It would order this month.' : `${preview}.`}
          </span>
          {below <= lead && (
            <span>Under {lead + 1} months of cover you may sell out before a new batch lands.</span>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          {current && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                onSave(null);
              }}
            >
              Turn off
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={qty <= 0}
            onClick={() => {
              onSave({ qty, belowMonths: below });
            }}
          >
            {current ? 'Save' : 'Turn on'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
