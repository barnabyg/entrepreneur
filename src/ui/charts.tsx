import { useId } from 'react';
import type { ScheduledBill } from '../engine/bills';
import type { FanPoint } from '../engine/forecast';
import type { HistoryPoint } from '../engine/state';
import { percentile } from '../engine/rng';
import {
  clampStart,
  density,
  keepApart,
  labelRuns,
  niceTicks,
  textWidth,
  type LabelBox,
} from './chartMath';
import { gbpK, num, ordinal } from './format';

const W = 640;
const RED = '#B91C1C';

// ---------- Cash: history plus a fan of likely futures ----------

export function CashChart({
  history,
  startCash,
  currentMonth,
  currentCash,
  fan,
  nowLabel = 'Now',
  maxMonths = 18,
  bills = [],
  outOfCashMonth = null,
}: {
  history: readonly HistoryPoint[];
  startCash: number;
  currentMonth: number;
  currentCash: number;
  fan: readonly FanPoint[];
  nowLabel?: string;
  maxMonths?: number;
  /** Known future outflows, drawn as cliffs. Any source (stock, loans, tax) can feed this. */
  bills?: readonly Pick<ScheduledBill, 'month' | 'amount' | 'label'>[];
  /** Month the middle forecast first drops below zero, drawn as a red line. */
  outOfCashMonth?: number | null;
}) {
  const ids = useId();
  const belowZeroId = `${ids}-below`;
  const H = 250;
  const left = 52;
  const right = W - 16;
  const top = 16;
  const bottom = H - 30;
  const past = [
    { month: 0, cash: startCash },
    ...history.map((h) => ({ month: h.month, cash: h.cash })),
  ];
  const nowX = currentMonth - 1;
  const lastMonth = Math.max(nowX + 1, fan[fan.length - 1]?.month ?? nowX + 1);
  const firstMonth = Math.max(0, lastMonth - maxMonths);
  const visible = past.filter((p) => p.month >= firstMonth);
  const values = [
    ...visible.map((p) => p.cash),
    currentCash,
    ...fan.flatMap((f) => [f.p5, f.p95]),
    0,
  ];
  const yMin = Math.min(...values);
  const yMax = Math.max(...values) * 1.05;
  const x = (m: number) => left + ((m - firstMonth) / (lastMonth - firstMonth)) * (right - left);
  const y = (v: number) => bottom - ((v - yMin) / (yMax - yMin || 1)) * (bottom - top);
  const ticks = niceTicks(yMin, yMax, 4);
  const start = { x: x(nowX), y: y(currentCash) };
  const band = (lo: keyof FanPoint, hi: keyof FanPoint) =>
    [
      `${start.x},${start.y}`,
      ...fan.map((f) => `${x(f.month)},${y(f[hi])}`),
      ...[...fan].reverse().map((f) => `${x(f.month)},${y(f[lo])}`),
    ].join(' ');
  const median = [`${start.x},${start.y}`, ...fan.map((f) => `${x(f.month)},${y(f.p50)}`)].join(
    ' ',
  );
  const pastLine = [
    ...visible.map((p) => `${x(p.month)},${y(p.cash)}`),
    `${start.x},${start.y}`,
  ].join(' ');
  const zeroRisk = fan.find((f) => f.p5 < 0);
  const zeroY = Math.min(bottom, Math.max(top, y(0)));
  const medianAt = (m: number) =>
    m <= nowX ? currentCash : (fan.find((f) => f.month === m)?.p50 ?? currentCash);
  const pxPerPound = (bottom - top) / (yMax - yMin || 1);
  const cliffs = [...groupByMonth(bills)]
    .filter(([m]) => m > nowX && m <= lastMonth)
    .map(([m, group]) => {
      const amount = group.reduce((sum, b) => sum + b.amount, 0);
      const y0 = y(medianAt(m - 1));
      return {
        month: m,
        amount,
        title: group.map((b) => `${b.label} ${gbpK(b.amount)}`).join(', '),
        x: x(m),
        y0,
        y1: Math.min(bottom, y0 + Math.max(6, amount * pxPerPound)),
      };
    })
    .sort((a, b) => a.month - b.month);
  // A run of identical monthly bills (loan payments) gets one label with a count, not a smudge.
  const runs = labelRuns(cliffs.map((c) => ({ month: c.month, text: gbpK(c.amount) })));
  const outX = outOfCashMonth !== null && outOfCashMonth <= lastMonth ? x(outOfCashMonth) : null;
  // Every label stays inside the viewBox, and none sits on another.
  const edgeMin = 2;
  const edgeMax = W - 2;
  const pillW = 112;
  const pillX = outX === null ? 0 : clampStart(outX - pillW / 2, pillW, edgeMin, edgeMax);
  // "Now" sits left of its line, unless that would run into the y-axis labels (at the start).
  const nowW = textWidth(nowLabel, 12);
  const nowTextX = start.x - 6 - nowW >= left + 2 ? start.x - 6 - nowW : start.x + 6;
  const riskText = 'Risk of £0';
  const riskW = textWidth(riskText, 11);
  const riskX =
    zeroRisk && outX === null
      ? clampStart(x(zeroRisk.month) - riskW / 2, riskW, left, edgeMax)
      : null;
  const fixedLabels: LabelBox[] = [
    { x: nowTextX, y: top, width: nowW, height: 14, priority: Infinity },
    ...(outX === null
      ? []
      : [{ x: pillX, y: top - 4, width: pillW, height: 20, priority: Infinity }]),
    ...(riskX === null
      ? []
      : [{ x: riskX, y: y(0) - 19, width: riskW, height: 13, priority: Infinity }]),
  ];
  const billLabels = cliffs.map((c, i) => {
    const count = runs[i] ?? 1;
    const text = count > 1 ? `−${gbpK(c.amount)}/mo ×${count}` : `−${gbpK(c.amount)}`;
    const width = textWidth(text, 11);
    const tx = clampStart(count > 1 ? c.x + 6 : c.x - 6 - width, width, edgeMin, edgeMax);
    const ty = Math.max(top + 10, c.y0 - 4);
    return {
      text,
      tx,
      ty,
      count,
      box: { x: tx, y: ty - 11, width, height: 13, priority: c.amount },
    };
  });
  // When bill labels would collide, the biggest bill keeps its label; the arrows all stay.
  const labelled = billLabels.filter((b) => b.count > 0);
  const kept = keepApart([...fixedLabels, ...labelled.map((b) => b.box)]).slice(fixedLabels.length);
  const showBill = new Set(labelled.filter((_, i) => kept[i]));
  const outLabel = outOfCashMonth !== null ? ` Likely out of cash in month ${outOfCashMonth}.` : '';
  const billsLabel =
    cliffs.length > 0
      ? ` Known bills: ${cliffs.map((c) => `${c.title} in month ${c.month}`).join('; ')}.`
      : '';
  const monthTicks = niceTicks(firstMonth, lastMonth, 6).filter((m) => Number.isInteger(m));

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Cash now ${gbpK(currentCash)}. In ${fan.length} months the middle estimate is ${gbpK(fan[fan.length - 1]?.p50 ?? currentCash)}.${outLabel}${billsLabel}`}
      style={{ width: '100%', height: 'auto' }}
    >
      <defs>
        <clipPath id={belowZeroId}>
          <rect x={left} y={zeroY} width={right - left} height={Math.max(0, bottom - zeroY)} />
        </clipPath>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke="#ECE8DF" />
          <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#5B6169">
            {gbpK(t)}
          </text>
        </g>
      ))}
      <polygon points={band('p5', 'p95')} fill="#0F766E" opacity="0.14" />
      <polygon points={band('p25', 'p75')} fill="#0F766E" opacity="0.28" />
      <polyline
        points={median}
        fill="none"
        stroke="#0F5E57"
        strokeWidth="2.5"
        strokeDasharray="6 4"
      />
      <g clipPath={`url(#${belowZeroId})`}>
        <rect
          x={left}
          y={zeroY}
          width={right - left}
          height={Math.max(0, bottom - zeroY)}
          fill={RED}
          opacity="0.05"
        />
        <polygon points={band('p5', 'p95')} fill={RED} opacity="0.3" />
        <polygon points={band('p25', 'p75')} fill={RED} opacity="0.45" />
        <polyline
          points={median}
          fill="none"
          stroke={RED}
          strokeWidth="2.5"
          strokeDasharray="6 4"
        />
      </g>
      <line x1={left} x2={right} y1={y(0)} y2={y(0)} stroke="#C2410C" strokeWidth="2" />
      {cliffs.map((c, i) => (
        <g key={c.month}>
          <title>{c.title}</title>
          <line x1={c.x} x2={c.x} y1={c.y0} y2={c.y1 - 5} stroke={RED} strokeWidth="2.5" />
          <polygon
            points={`${c.x - 5},${c.y1 - 7} ${c.x + 5},${c.y1 - 7} ${c.x},${c.y1}`}
            fill={RED}
          />
          {billLabels[i] && showBill.has(billLabels[i]) && (
            <text
              className="chart-halo"
              x={billLabels[i].tx}
              y={billLabels[i].ty}
              fontSize="11"
              fontWeight="700"
              fill={RED}
            >
              {billLabels[i].text}
            </text>
          )}
        </g>
      ))}
      {outX !== null && outOfCashMonth !== null && (
        <g>
          <line x1={outX} x2={outX} y1={top} y2={bottom} stroke={RED} strokeWidth="2.5" />
          <rect x={pillX} y={top - 4} width={pillW} height="20" rx="10" fill={RED} />
          <text
            x={pillX + pillW / 2}
            y={top + 10}
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fill="#fff"
          >
            {`Out of cash · M${outOfCashMonth}`}
          </text>
        </g>
      )}
      <polyline
        points={pastLine}
        fill="none"
        stroke="#1A1D21"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <circle cx={start.x} cy={start.y} r="6" fill="#1A1D21" stroke="#fff" strokeWidth="2" />
      <line x1={start.x} x2={start.x} y1={top} y2={bottom} stroke="#1A1D21" strokeDasharray="2 3" />
      <text
        className="chart-halo"
        x={nowTextX}
        y={top + 12}
        fontSize="12"
        fontWeight="700"
        fill="#1A1D21"
      >
        {nowLabel}
      </text>
      {riskX !== null && (
        <text className="chart-halo" x={riskX} y={y(0) - 8} fontSize="11" fill="#9A3412">
          {riskText}
        </text>
      )}
      {monthTicks.map((m) => (
        <text key={m} x={x(m)} y={H - 8} textAnchor="middle" fontSize="11" fill="#5B6169">
          {m === 0 ? 'Start' : `M${m}`}
        </text>
      ))}
    </svg>
  );
}

// ---------- Distribution of possible outcomes ----------

export interface Series {
  samples: readonly number[];
  colour: string;
  label: string;
  dashed?: boolean;
}

export interface Marker {
  value: number;
  label: string;
  colour: string;
}

export function Distribution({
  series,
  breakEven,
  markers = [],
  unit = 'units',
  shadeBelow,
}: {
  series: readonly Series[];
  breakEven?: number;
  markers?: readonly Marker[];
  unit?: string;
  /** Shade the first series below this value (e.g. outcomes worse than the actual result). */
  shadeBelow?: number;
}) {
  const clipId = useId();
  const H = 250;
  const left = 20;
  const right = W - 20;
  const top = 36;
  const bottom = H - 34;
  const highs = series.map((s) => percentile(s.samples, 0.985));
  const xMax = Math.max(
    10,
    ...highs,
    ...(breakEven !== undefined && Number.isFinite(breakEven) ? [breakEven * 1.2] : []),
    ...markers.map((m) => m.value * 1.12),
  );
  const steps = 90;
  const xs = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * xMax);
  const curves = series.map((s) => density(s.samples, xs));
  const peak = Math.max(1e-12, ...curves.flat());
  const x = (v: number) => left + (v / xMax) * (right - left);
  const y = (d: number) => bottom - (d / peak) * (bottom - top);
  const path = (c: readonly number[]) =>
    `M${x(0)},${bottom} ` +
    c.map((d, i) => `L${x(xs[i] ?? 0)},${y(d)}`).join(' ') +
    ` L${x(xMax)},${bottom} Z`;
  const ticks = niceTicks(0, xMax, 5);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={series
        .map(
          (s) =>
            `${s.label}: 9 in 10 outcomes between ${num(percentile(s.samples, 0.05))} and ${num(percentile(s.samples, 0.95))} ${unit}`,
        )
        .join('. ')}
      style={{ width: '100%', height: 'auto' }}
    >
      <defs>
        {shadeBelow !== undefined && (
          <clipPath id={clipId}>
            <rect x={left} y={0} width={Math.max(0, x(shadeBelow) - left)} height={H} />
          </clipPath>
        )}
      </defs>
      {series.map((s, i) => {
        const c = curves[i] ?? [];
        return (
          <g key={s.label}>
            <path
              d={path(c)}
              fill={s.colour}
              fillOpacity={s.dashed ? 0.08 : 0.22}
              stroke={s.colour}
              strokeWidth={s.dashed ? 2 : 2.5}
              strokeDasharray={s.dashed ? '6 4' : undefined}
            />
            {i === 0 && shadeBelow !== undefined && (
              <path d={path(c)} fill="#C2410C" fillOpacity="0.35" clipPath={`url(#${clipId})`} />
            )}
          </g>
        );
      })}
      {breakEven !== undefined && Number.isFinite(breakEven) && breakEven < xMax && (
        <g>
          <line
            x1={x(breakEven)}
            x2={x(breakEven)}
            y1={top - 8}
            y2={bottom}
            stroke="#1A1D21"
            strokeDasharray="3 3"
          />
          <text x={x(breakEven) + 6} y={top - 12} fontSize="12" fill="#1A1D21">
            Break-even {num(breakEven)}
          </text>
        </g>
      )}
      {markers.map((m, i) => (
        <g key={m.label}>
          <line
            x1={x(m.value)}
            x2={x(m.value)}
            y1={top - 24 + i * 14}
            y2={bottom}
            stroke={m.colour}
            strokeWidth="3"
          />
          <text
            x={x(m.value) - 6}
            y={top - 12 + i * 14}
            textAnchor="end"
            fontSize="12"
            fontWeight="700"
            fill={m.colour}
          >
            {m.label}
          </text>
        </g>
      ))}
      <line x1={left} x2={right} y1={bottom} y2={bottom} stroke="#B8B2A4" />
      {ticks.map((t) => (
        <text key={t} x={x(t)} y={H - 12} textAnchor="middle" fontSize="11" fill="#5B6169">
          {num(t)}
        </text>
      ))}
    </svg>
  );
}

// ---------- Monthly sales with a luck dot per month ----------

export function SalesChart({ history }: { history: readonly HistoryPoint[] }) {
  const H = 210;
  const rows = history.slice(-18);
  const left = 52;
  const right = W - 10;
  const top = 26;
  const bottom = H - 34;
  const max = Math.max(10, ...rows.map((r) => r.unitsSold));
  const ticks = niceTicks(0, max, 3);
  const slot = (right - left) / Math.max(rows.length, 6);
  const barW = Math.min(28, slot * 0.6);
  const y = (v: number) => bottom - (v / max) * (bottom - top);
  const luckColour = (p: number) => (p < 0.35 ? '#C2410C' : p > 0.65 ? '#0F766E' : '#8A8478');

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Units sold per month, latest ${num(rows[rows.length - 1]?.unitsSold ?? 0)}`}
      style={{ width: '100%', height: 'auto' }}
    >
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke="#ECE8DF" />
          <text x={left - 8} y={y(t) + 5} textAnchor="end" fontSize="15" fill="#5B6169">
            {num(t)}
          </text>
        </g>
      ))}
      {rows.map((r, i) => {
        const cx = left + slot * i + slot / 2;
        return (
          <g key={r.month}>
            <title>
              {`Month ${r.month}: ${num(r.unitsSold)} sold, ${r.operatingProfit > 0 ? 'profit' : 'loss'} ${gbpK(Math.abs(r.operatingProfit))}${r.luck === null ? '' : `, luck ${ordinal(r.luck * 100)} percentile`}`}
            </title>
            <rect
              x={cx - barW / 2}
              y={y(r.unitsSold)}
              width={barW}
              height={Math.max(0, bottom - y(r.unitsSold))}
              rx="3"
              // Profit green, loss light grey: the dark grey used before read as green.
              fill={r.operatingProfit > 0 ? '#0F766E' : '#C9C3B6'}
            />
            {r.luck !== null && <circle cx={cx} cy={top - 12} r="5" fill={luckColour(r.luck)} />}
            <text x={cx} y={H - 10} textAnchor="middle" fontSize="15" fill="#5B6169">
              {r.month}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function groupByMonth<T extends { month: number }>(items: readonly T[]): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const item of items) groups.set(item.month, [...(groups.get(item.month) ?? []), item]);
  return groups;
}
