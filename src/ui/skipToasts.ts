import type { SkipResult } from '../engine/skipAhead';
import type { ToastItem } from './overlays';

/**
 * Notifications for a skip: the news from every month but the last (whose own playback shows
 * it), newest first, and why skipping stopped.
 */
export function skipToasts(result: SkipResult, nextId: () => number): ToastItem[] {
  const earlier = result.reports.slice(0, -1).flatMap((r) => r.events);
  const news: ToastItem[] = earlier
    .filter((e) => e.tier !== 'modal')
    .reverse()
    .map((e) => ({
      id: nextId(),
      title: e.title,
      body: e.body,
      tone: e.tone,
      character: e.character,
    }));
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
