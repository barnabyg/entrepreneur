import { range90 } from '../engine/knowledge';
import { FACT_LABELS } from '../engine/products';
import type { SkipResult } from '../engine/skipAhead';
import type { GameEvent, ResearchResult } from '../engine/state';
import { formatFact } from './format';
import type { ToastItem } from './overlays';

/** A month's news as a toast. */
export function eventToast(e: GameEvent, id: number): ToastItem {
  return { id, title: e.title, body: e.body, tone: e.tone, character: e.character };
}

/** A research result as a toast, or null when it changed nothing. */
export function researchToast(r: ResearchResult, id: number): ToastItem | null {
  if (r.after === r.before) return null;
  const [lo, hi] = range90(r.after);
  return {
    id,
    title: `${r.after.source}: results`,
    body: `${FACT_LABELS[r.fact]}: ${formatFact(r.fact, lo)}–${formatFact(r.fact, hi)}.`,
    tone: 'good',
    character: 'dev',
  };
}

/**
 * Notifications for a skip: why skipping stopped, then the news and research results from
 * every month but the last (whose own playback shows them), newest first.
 */
export function skipToasts(result: SkipResult, nextId: () => number): ToastItem[] {
  const news: ToastItem[] = [];
  for (const r of result.reports.slice(0, -1).reverse()) {
    for (const res of r.research) {
      const t = researchToast(res, nextId());
      if (t) news.push(t);
    }
    for (const e of [...r.events].reverse()) {
      if (e.tier !== 'modal') news.push(eventToast(e, nextId()));
    }
  }
  const n = result.reports.length;
  return [
    {
      id: nextId(),
      title: `Skipped ${String(n)} month${n === 1 ? '' : 's'}`,
      body: `Stopped: ${result.reason}`,
      tone: 'neutral',
      character: 'dev',
    },
    ...news,
  ];
}

/** Titles shown in a fold's body before "and more". */
const FOLD_PREVIEW = 3;

/**
 * At most `max` toasts, newest first. Whatever does not fit is folded into one last toast that
 * lists every title it holds (earlier folds included) and opens the news log, so a long skip
 * loses nothing.
 */
export function fitToasts(
  items: readonly ToastItem[],
  max: number,
  nextId: () => number,
): ToastItem[] {
  if (items.length <= max) return [...items];
  const kept = items.slice(0, max - 1);
  const more = items.slice(max - 1).flatMap((t) => t.more ?? [t.title]);
  const preview = more.slice(0, FOLD_PREVIEW).join(' · ');
  return [
    ...kept,
    {
      id: nextId(),
      title: `${String(more.length)} more updates`,
      body: more.length > FOLD_PREVIEW ? `${preview} · and more in the news log.` : `${preview}.`,
      tone: 'neutral',
      character: 'dev',
      more,
    },
  ];
}
