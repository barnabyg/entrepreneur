import { percentile } from '../engine/rng';

/** Round tick values for an axis from 0 (or min) to max. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min;
  if (span <= 0) return [min];
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(v);
  return ticks;
}

/** Gaussian kernel density of sorted samples evaluated at xs. */
export function density(samples: readonly number[], xs: readonly number[]): number[] {
  const n = samples.length;
  if (n === 0) return xs.map(() => 0);
  const iqr = percentile(samples, 0.75) - percentile(samples, 0.25);
  const sd = Math.sqrt(
    samples.reduce((a, s) => a + s * s, 0) / n - (samples.reduce((a, s) => a + s, 0) / n) ** 2,
  );
  const spread = Math.max(1e-6, Math.min(sd, iqr / 1.34 || sd));
  const h = Math.max(0.9 * spread * n ** -0.2, (xs[xs.length - 1] ?? 1) / 120);
  return xs.map((x) => {
    let sum = 0;
    for (const s of samples) {
      const u = (x - s) / h;
      if (u > -4 && u < 4) sum += Math.exp(-0.5 * u * u);
    }
    return sum / (n * h * Math.sqrt(2 * Math.PI));
  });
}

/** Fraction of samples at or above a threshold. */
export function shareAtLeast(samples: readonly number[], threshold: number): number {
  if (samples.length === 0) return 0;
  return samples.filter((s) => s >= threshold).length / samples.length;
}

/**
 * Collapse runs of identical labels in consecutive months into one. Returns, per item, how many
 * items its label stands for: the run's length on the first item, 0 on the rest.
 */
export function labelRuns(items: readonly { month: number; text: string }[]): number[] {
  const counts = items.map(() => 1);
  let start = 0;
  items.forEach((item, i) => {
    const prev = items[i - 1];
    if (prev?.text === item.text && prev.month + 1 === item.month) {
      counts[start] = (counts[start] ?? 1) + 1;
      counts[i] = 0;
    } else {
      start = i;
    }
  });
  return counts;
}

/** Rough width of a line of chart text: about 0.6 em a character, bold or not. */
export function textWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.6;
}

/** Left edge for a box of `width` that wants to start at `x0`, kept between `min` and `max`. */
export function clampStart(x0: number, width: number, min: number, max: number): number {
  return Math.max(min, Math.min(max - width, x0));
}

export interface LabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Higher wins a collision. Use Infinity for a label that must always show. */
  priority: number;
}

/**
 * Which labels to draw so that none overlap: highest priority first, each one kept only if it
 * clears every label already kept by `gap`. Returns, per box, whether to draw it.
 */
export function keepApart(boxes: readonly LabelBox[], gap = 4): boolean[] {
  const order = boxes
    .map((_, i) => i)
    .sort((a, b) => (boxes[b]?.priority ?? 0) - (boxes[a]?.priority ?? 0));
  const kept: LabelBox[] = [];
  const show = boxes.map(() => false);
  for (const i of order) {
    const b = boxes[i];
    if (!b) continue;
    const clash = kept.some(
      (k) =>
        b.x < k.x + k.width + gap &&
        k.x < b.x + b.width + gap &&
        b.y < k.y + k.height + gap &&
        k.y < b.y + b.height + gap,
    );
    if (!clash) {
      kept.push(b);
      show[i] = true;
    }
  }
  return show;
}

/**
 * How full a bar is, from 0 to 1, for a value on a scale that starts at zero. A negative value
 * is drawn by its size, and a value past the scale fills the bar.
 */
export function barFraction(value: number, scale: number): number {
  if (!(scale > 0) || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.abs(value) / scale);
}

/** Where a value sits, from 0 to 1, on a log axis from lo to hi. Clamped to the axis. */
export function logFraction(value: number, lo: number, hi: number): number {
  if (!(lo > 0) || !(hi > lo) || !(value > 0)) return 0;
  return Math.min(1, Math.max(0, (Math.log(value) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))));
}
