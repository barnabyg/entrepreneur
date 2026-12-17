/** Plain-text formatting shared by engine copy (feed, events, lessons) and the UI. */

/** Pounds, rounded: `£12,345`, `−£500`. */
export const gbp = (n: number): string =>
  `${n < 0 ? '−' : ''}£${Math.round(Math.abs(n)).toLocaleString('en-GB')}`;

/** A rounded number with thousands separators: `12,345`. */
export const num = (n: number): string => Math.round(n).toLocaleString('en-GB');

/** A share 0..1 as a whole percentage: `25%`. */
export const pct = (share: number): string => `${Math.round(share * 100)}%`;

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
