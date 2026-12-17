/** The run's calendar: how long it lasts and how months group into financial years. A leaf
 * module, so status, tax and VAT can all share it without importing each other. */

/** The run is won by reaching the end of this month solvent, with year 2's tax paid. */
export const MAX_MONTHS = 36;
export const YEAR_MONTHS = 12;

/** The financial year a month falls in, from 1. */
export const yearOf = (month: number) => Math.ceil(month / YEAR_MONTHS);
