/** Plain-text formatting shared by engine copy (feed, events, lessons) and the UI. */

/** Pounds, rounded: `£12,345`, `−£500`. */
export const gbp = (n: number): string =>
  `${n < 0 ? '−' : ''}£${Math.round(Math.abs(n)).toLocaleString('en-GB')}`;

/** Pounds and pence: `£20.82`, `−£0.55`. For unit costs and other per-unit sums. */
export const poundsPence = (n: number): string => `${n < 0 ? '−' : ''}£${Math.abs(n).toFixed(2)}`;

/** Pounds with pence for small sums: `£0.55`; whole pounds from £10. */
export const pence = (n: number): string => (Math.abs(n) < 10 ? poundsPence(n) : gbp(n));

/** A rounded number with thousands separators: `12,345`. */
export const num = (n: number): string => Math.round(n).toLocaleString('en-GB');

/** A share 0..1 as a whole percentage: `25%`. */
export const pct = (share: number): string => `${Math.round(share * 100)}%`;

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A name as it reads mid-sentence: `Aluminium` becomes `aluminium`, but an
 * acronym keeps its capitals, so `ABS plastic` stays `ABS plastic`.
 */
export function midSentence(name: string): string {
  const first = name.split(' ')[0] ?? '';
  const acronym = first.length > 1 && first === first.toUpperCase() && /[A-Z]/.test(first);
  return acronym ? name : name.charAt(0).toLowerCase() + name.slice(1);
}
