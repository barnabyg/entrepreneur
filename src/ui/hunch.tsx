import { hunchCosts, type ProductDef } from '../engine/products';
import { gbp, num } from './format';

const W = 236;
const H = 78;
const TOP = 12;
const BASE = 62;
const SMALL = '#EA580C';
const VOLUME = '#0D9488';

const sizeLabel = (qty: number) => (qty >= 1000 ? `${String(qty / 1000)}k` : String(qty));

/** The idea card's hunch: what one unit costs at the batch sizes a founder can afford first,
 * and at volume, with a tiny cost-by-batch chart against what people pay. Estimates only. */
export function HunchCost({ product }: { product: ProductDef }) {
  const { firstBatch, atScale, curve } = hunchCosts(product);
  const wtp = product.priors.wtp.median;
  const ship = product.shippingPerUnit;
  const max = Math.max(wtp, ...curve.map((p) => p.unitCost + ship)) * 1.05;
  const y = (v: number) => BASE - (v / max) * (BASE - TOP);
  const slot = W / curve.length;
  const bar = slot * 0.62;
  const priceY = y(wtp);
  return (
    <>
      <p>
        Your hunch: people pay about {gbp(wtp)}. Each one costs about{' '}
        <strong>{gbp(firstBatch.unitCost)}</strong> to make in a first small batch of{' '}
        {num(firstBatch.qty)}, and about {gbp(atScale.unitCost)} at {num(atScale.qty)} a time
        {atScale.tooling > 0
          ? `, after ${gbp(atScale.tooling)} of tooling and with orders of at least ${num(atScale.minOrder)}`
          : ''}
        .
      </p>
      <svg
        viewBox={`0 0 ${String(W)} ${String(H)}`}
        width="100%"
        role="img"
        aria-label={`Cost to make and ship one unit by batch size, from ${gbp(
          (curve[0]?.unitCost ?? 0) + ship,
        )} at ${num(curve[0]?.qty ?? 0)} to ${gbp((curve.at(-1)?.unitCost ?? 0) + ship)} at ${num(
          curve.at(-1)?.qty ?? 0,
        )}, against about ${gbp(wtp)} people pay`}
        style={{ display: 'block', overflow: 'visible' }}
      >
        {curve.map((p, i) => {
          const x = i * slot + (slot - bar) / 2;
          const colour = p.method === 'smallBatch' ? SMALL : VOLUME;
          const makeTop = y(p.unitCost);
          const shipTop = y(p.unitCost + ship);
          return (
            <g key={p.qty}>
              <rect
                x={x}
                y={shipTop}
                width={bar}
                height={makeTop - shipTop}
                fill={colour}
                opacity={0.35}
                rx={1.5}
              />
              <rect x={x} y={makeTop} width={bar} height={BASE - makeTop} fill={colour} rx={1.5} />
              <text
                x={x + bar / 2}
                y={H - 4}
                textAnchor="middle"
                fontSize={9}
                fill="currentColor"
                opacity={0.7}
              >
                {sizeLabel(p.qty)}
              </text>
            </g>
          );
        })}
        <line
          x1={0}
          x2={W}
          y1={priceY}
          y2={priceY}
          stroke="currentColor"
          strokeDasharray="3 3"
          strokeWidth={1.2}
          opacity={0.8}
        />
        <text x={W} y={priceY - 3} textAnchor="end" fontSize={9} fill="currentColor">
          people pay {gbp(wtp)}
        </text>
      </svg>
      <p style={{ fontSize: 12, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <span>
          <span style={{ color: SMALL }}>■</span> small batch
        </span>
        <span>
          <span style={{ color: VOLUME }}>■</span> mould or factory
        </span>
        <span>pale: shipping</span>
      </p>
    </>
  );
}
