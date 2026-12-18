import { motion } from 'motion/react';
import { useId, useState } from 'react';
import { canFinanceTooling, equipmentTerms, financeTooling } from '../engine/equipment';
import { range90 } from '../engine/knowledge';
import {
  canChooseMethod,
  canCommissionTooling,
  canRefinePrototype,
  chosenMethod,
  commissionTooling,
  costCurve,
  methodOutlook,
  refinePrototype,
  REFINE_COST,
  REFINE_MONTHS,
  toolingDue,
  toolingName,
  toolingReady,
  customsOutlook,
  leadTimeOutlook,
} from '../engine/manufacturing';
import { stageMonths } from '../engine/pace';
import { productById, type MethodDef, type MethodId } from '../engine/products';
import type { GameEvent, GameState } from '../engine/state';
import { niceTicks } from './chartMath';
import { customsText, endOfMonth, gbp, gbpK, leadTimeText, num } from './format';
import { Modal } from './modals';
import type { Update } from './update';

const METHOD_COLOUR: Record<MethodId, string> = {
  smallBatch: '#C2410C',
  injection: '#0F766E',
  overseas: '#3A3F45',
};

const pctRange = (lo: number, hi: number) => `${(lo * 100).toFixed(1)}–${(hi * 100).toFixed(1)}%`;

function sizesText(m: MethodDef): string {
  const lo = m.sizes[0] ?? 0;
  const hi = m.sizes[m.sizes.length - 1] ?? 0;
  return `${num(lo)}–${num(hi)} units`;
}

function MethodIcon({ id }: { id: MethodId }) {
  const c = METHOD_COLOUR[id];
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
      <rect x="1" y="1" width="42" height="42" rx="10" fill={`${c}14`} stroke={`${c}55`} />
      {id === 'smallBatch' && (
        <g stroke={c} strokeWidth="2" fill="none" strokeLinecap="round">
          <path d="M12 12h20v6H12z" />
          <path d="M22 18v6" />
          <path d="M15 32h14M17 28h10" />
        </g>
      )}
      {id === 'injection' && (
        <g stroke={c} strokeWidth="2" fill="none" strokeLinejoin="round">
          <path d="M9 14h11v16H9zM24 14h11v16H24z" />
          <path d="M20 22h4" />
          <circle cx="14.5" cy="22" r="2.5" fill={c} />
          <circle cx="29.5" cy="22" r="2.5" fill={c} />
        </g>
      )}
      {id === 'overseas' && (
        <g stroke={c} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 27h28l-4 6H12z" />
          <path d="M13 27v-6h8v6M23 27v-9h8v9" />
          <path d="M6 37c3 0 3-2 6-2s3 2 6 2 3-2 6-2 3 2 6 2 3-2 6-2" />
        </g>
      )}
    </svg>
  );
}

/** Total cost (tooling plus units) against order size for every method, from estimates. */
export function CostChart({ state, focus }: { state: GameState; focus: string | null }) {
  const clip = useId();
  const methods = productById(state.productId).methods;
  const curves = methods.map((m) => ({ m, points: costCurve(state, m.id) }));
  const W = 560;
  const H = 230;
  const pad = { l: 56, r: 16, t: 14, b: 34 };
  const xMin = Math.log10(100);
  const xMax = Math.log10(10_000);
  // Scale to the sizes each maker accepts; the dashed parts beyond are for comparison.
  const yMax = Math.max(
    1,
    ...curves.flatMap((c) => c.points.filter((p) => p.allowed).map((p) => p.high)),
  );
  const ticks = niceTicks(0, yMax, 4);
  const top = ticks[ticks.length - 1] ?? yMax;
  const x = (q: number) => pad.l + ((Math.log10(q) - xMin) / (xMax - xMin)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / Math.max(top, yMax)) * (H - pad.t - pad.b);
  return (
    <figure className="cost-chart" style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label="Total cost against order size for each way of making it"
      >
        <clipPath id={clip}>
          <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} />
        </clipPath>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#ECE8DF" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#5B6169">
              {gbpK(t)}
            </text>
          </g>
        ))}
        {[100, 250, 500, 1000, 2500, 5000, 10000].map((q) => (
          <text key={q} x={x(q)} y={H - 12} textAnchor="middle" fontSize="11" fill="#5B6169">
            {q >= 1000 ? `${q / 1000}k` : q}
          </text>
        ))}
        <g clipPath={`url(#${clip})`}>
          {curves.map(({ m, points }) => {
            const colour = METHOD_COLOUR[m.id];
            const dim = focus !== null && focus !== m.id;
            const ok = points.filter((p) => p.allowed);
            const band = [
              ...ok.map((p) => `${x(p.qty)},${y(p.high)}`),
              ...[...ok].reverse().map((p) => `${x(p.qty)},${y(p.low)}`),
            ].join(' ');
            const line = ok.map((p) => `${x(p.qty)},${y(p.mid)}`).join(' ');
            const ghost = points.map((p) => `${x(p.qty)},${y(p.mid)}`).join(' ');
            return (
              <motion.g
                key={m.id}
                animate={{ opacity: dim ? 0.25 : 1 }}
                transition={{ duration: 0.25 }}
              >
                <polyline
                  points={ghost}
                  fill="none"
                  stroke={colour}
                  strokeWidth={1.25}
                  strokeDasharray="3 5"
                  opacity={0.6}
                />
                <polygon points={band} fill={colour} opacity={0.12} />
                <polyline
                  points={line}
                  fill="none"
                  stroke={colour}
                  strokeWidth={focus === m.id ? 3 : 2}
                />
                {ok.map((p) => (
                  <circle key={p.qty} cx={x(p.qty)} cy={y(p.mid)} r={3.5} fill={colour} />
                ))}
              </motion.g>
            );
          })}
        </g>
        <text x={W - pad.r} y={H - 0} textAnchor="end" fontSize="11" fill="#5B6169">
          Order size (units)
        </text>
      </svg>
      <figcaption className="cost-legend">
        {methods.map((m) => (
          <span key={m.id}>
            <i style={{ background: METHOD_COLOUR[m.id] }} />
            {m.name}
            {toolingDue(state, m.id) > 0 ? ` (incl. ${gbp(m.toolingCost)} tooling)` : ''}
          </span>
        ))}
        <span className="hint">
          Shaded: 9 in 10 range of your cost estimate. Dashed: sizes that maker won't take.
        </span>
      </figcaption>
    </figure>
  );
}

function MethodCard({
  state,
  method,
  selected,
  current,
  onSelect,
}: {
  state: GameState;
  method: MethodDef;
  selected: boolean;
  current: boolean;
  onSelect: () => void;
}) {
  const outlook = methodOutlook(state, method.id);
  const mid = method.sizes[Math.floor(method.sizes.length / 2)] ?? 1000;
  const point = costCurve(state, method.id).find((p) => p.qty === mid);
  const unitLo = point ? (point.low - toolingDue(state, method.id)) / mid : 0;
  const unitHi = point ? (point.high - toolingDue(state, method.id)) / mid : 0;
  const [dLo, dHi] = range90(outlook.defect);
  const t = state.design.tooling;
  const toolingText =
    method.toolingCost === 0
      ? 'None'
      : t.method === method.id && t.status === 'done'
        ? 'Made'
        : t.method === method.id && t.status === 'building'
          ? 'Being made'
          : `${gbp(method.toolingCost)} · ${method.toolingMonths} months`;
  return (
    <motion.button
      type="button"
      layout
      className={`material-card method-card ${selected ? 'selected' : ''}`}
      aria-pressed={selected}
      aria-label={`${method.name}: ${method.blurb}`}
      onClick={onSelect}
      whileHover={{ y: -3 }}
      style={{ borderTop: `4px solid ${METHOD_COLOUR[method.id]}` }}
    >
      <div className="material-card-top">
        <MethodIcon id={method.id} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <strong>{method.name}</strong>
          {current && <span className="material-badge">Current</span>}
        </div>
      </div>
      <span className="hint">{method.blurb}</span>
      <dl className="effect-list">
        <div className="effect-row">
          <dt>Per unit at {num(mid)}</dt>
          <dd>
            £{unitLo.toFixed(2)}–£{unitHi.toFixed(2)}
          </dd>
        </div>
        <div className="effect-row">
          <dt>Tooling</dt>
          <dd>{toolingText}</dd>
        </div>
        <div className="effect-row">
          <dt>Lead time</dt>
          <dd>{leadTimeText(leadTimeOutlook(state, method.id))}</dd>
        </div>
        <div className="effect-row">
          <dt>Orders</dt>
          <dd>{sizesText(method)}</dd>
        </div>
        <div className="effect-row">
          <dt>Units that break</dt>
          <dd>{pctRange(dLo, dHi)}</dd>
        </div>
        <div className="effect-row">
          <dt>Customs risk</dt>
          <dd className={method.customsRisk > 0 ? 'effect-bad' : ''}>
            {customsText(customsOutlook(state, method.id))}
          </dd>
        </div>
      </dl>
    </motion.button>
  );
}

export function MethodModal({
  state,
  onChoose,
  onClose,
}: {
  state: GameState;
  onChoose: (methodId: string) => void;
  onClose: () => void;
}) {
  const product = productById(state.productId);
  const current = state.design.method;
  const [pick, setPick] = useState<string>(current ?? product.methods[0]?.id ?? '');
  const picked = product.methods.find((m) => m.id === pick);
  const block = canChooseMethod(state, pick);
  return (
    <Modal label="Choose how it is made" onClose={onClose}>
      <div className="modal-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="kicker">MANUFACTURING</span>
          <h1>How is it made?</h1>
          <span style={{ color: 'var(--night-text)', maxWidth: 620 }}>
            Tooling is a bet on volume: a mould makes every unit cheap, but you pay for it before
            you sell one. The lines show what each route would cost you in total, by order size.
          </span>
        </div>
      </div>
      <div className="modal-body">
        <CostChart state={state} focus={pick} />
        <div className="material-grid" role="group" aria-label="Manufacturing methods">
          {product.methods.map((m) => (
            <MethodCard
              key={m.id}
              state={state}
              method={m}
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
            Switching later
          </span>
          <span>
            Switching method is free and you can switch after a batch. A mould fits one design:
            change the material after it is cut and you need a new one.
          </span>
        </div>
        {block !== null && (
          <span className="block-reason" role="status">
            {block}
          </span>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-big" onClick={onClose}>
            {current ? 'Keep current' : 'Not yet'}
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
            {picked ? `Make it by ${picked.name.toLowerCase()}` : 'Choose'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Roadmap body for the Manufacturing stage: method, tooling and the second prototype round. */
export function ManufacturingStage({
  state,
  update,
  onOpen,
}: {
  state: GameState;
  update: Update;
  onOpen: () => void;
}) {
  const method = chosenMethod(state);
  const refineBlock = canRefinePrototype(state);
  const toolBlock = canCommissionTooling(state);
  const t = state.design.tooling;
  const showRefine =
    state.prototype.status === 'done' && state.design.iterations === 0 && t.status === 'none';
  if (!method) {
    return (
      <button
        type="button"
        className="btn btn-dark btn-small"
        disabled={state.design.material === null}
        title={state.design.material === null ? 'Choose a material first' : undefined}
        onClick={onOpen}
      >
        Choose how it is made…
      </button>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
      <span className="hint">
        {method.name}.{' '}
        {method.toolingCost === 0
          ? 'No tooling needed.'
          : toolingReady(state)
            ? `The ${toolingName(method)} is ready.`
            : t.method === method.id && t.status === 'building'
              ? `The ${toolingName(method)} is ready at the ${endOfMonth(t.readyMonth, state.ops.month)}.`
              : `Needs a ${toolingName(method)} first.`}
      </span>
      {method.toolingCost > 0 && toolBlock === null && (
        <button
          type="button"
          className="btn btn-primary btn-small"
          onClick={() => {
            update(commissionTooling);
          }}
        >
          Pay for the {toolingName(method)} · {gbp(method.toolingCost)} · {method.toolingMonths}{' '}
          months
        </button>
      )}
      {method.toolingCost > 0 && toolBlock === 'Not enough cash' && (
        <span className="hint">
          The {toolingName(method)} costs {gbp(method.toolingCost)}.
        </span>
      )}
      {method.toolingCost > 0 && (toolBlock === null || toolBlock === 'Not enough cash') && (
        <FinanceTooling state={state} update={update} />
      )}
      {showRefine && (
        <button
          type="button"
          className="btn btn-small"
          disabled={refineBlock !== null}
          title={refineBlock ?? 'Fewer units break. Only before tooling.'}
          onClick={() => {
            update(refinePrototype);
          }}
        >
          Second prototype round · {gbp(REFINE_COST)} · {stageMonths(state, REFINE_MONTHS)}{' '}
          {stageMonths(state, REFINE_MONTHS) === 1 ? 'month' : 'months'}
        </button>
      )}
      <button type="button" className="btn btn-small" onClick={onOpen}>
        Compare methods…
      </button>
    </div>
  );
}

/** Moment detail: the two halves of the mould open on the first part. */
export function ToolingReveal({ event }: { event: GameEvent }) {
  const lead = event.data.leadTime ?? 0;
  return (
    <div className="mould-reveal">
      <svg viewBox="0 0 320 150" width="100%" aria-hidden="true">
        <defs>
          <linearGradient id="steel" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="#E5E7EB" />
            <stop offset="1" stopColor="#9CA3AF" />
          </linearGradient>
        </defs>
        <motion.g
          initial={{ x: 62 }}
          animate={{ x: 0 }}
          transition={{ delay: 0.35, type: 'spring', stiffness: 120, damping: 16 }}
        >
          <rect x="20" y="20" width="96" height="110" rx="8" fill="url(#steel)" stroke="#6B7078" />
          <rect x="96" y="45" width="20" height="60" rx="4" fill="#6B7078" opacity="0.35" />
        </motion.g>
        <motion.g
          initial={{ x: -62 }}
          animate={{ x: 0 }}
          transition={{ delay: 0.35, type: 'spring', stiffness: 120, damping: 16 }}
        >
          <rect x="204" y="20" width="96" height="110" rx="8" fill="url(#steel)" stroke="#6B7078" />
          <rect x="204" y="45" width="20" height="60" rx="4" fill="#6B7078" opacity="0.35" />
        </motion.g>
        <motion.g
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.75, type: 'spring', stiffness: 220, damping: 14 }}
          style={{ transformOrigin: '160px 75px' }}
        >
          <rect x="132" y="42" width="56" height="66" rx="16" fill="#0F766E" />
          <rect x="142" y="52" width="14" height="36" rx="7" fill="#fff" opacity="0.35" />
        </motion.g>
        {[0, 1, 2, 3].map((i) => (
          <motion.circle
            key={i}
            cx={140 + i * 14}
            cy={30}
            r={3}
            fill="#FDBA74"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: [0, 1, 0], y: -12 }}
            transition={{ delay: 0.9 + i * 0.1, duration: 0.9 }}
          />
        ))}
      </svg>
      <div className="mould-facts">
        <span>
          <strong>{gbp(event.data.cost ?? 0)}</strong> paid up front
        </span>
        <span>
          <strong>{lead}</strong> {lead === 1 ? 'month' : 'months'} from order to stock
        </span>
      </div>
    </div>
  );
}

/** Equipment finance: a deposit now and monthly repayments, or the lender's reason for no. */
function FinanceTooling({ state, update }: { state: GameState; update: Update }) {
  const block = canFinanceTooling(state);
  const terms = equipmentTerms(state);
  return (
    <button
      type="button"
      className="btn btn-small"
      disabled={block !== null}
      title={
        block ?? `A lender pays the rest, secured on the tooling. No personal guarantee, no shares.`
      }
      onClick={() => {
        update(financeTooling);
      }}
    >
      Finance it · {gbp(terms.deposit)} now, then {gbp(terms.monthlyPayment)} a month for{' '}
      {terms.months} months
    </button>
  );
}
