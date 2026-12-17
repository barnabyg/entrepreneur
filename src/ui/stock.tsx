import { stockOutlook, stockRunsShort } from '../engine/autoReorder';
import type { GameState } from '../engine/state';
import { coverText, num, stockLines } from './format';

/** Top-bar stat: units in stock and how many months of recent sales they and orders cover. */
export function StockStat({ state }: { state: GameState }) {
  const o = stockOutlook(state);
  const short = o !== null && stockRunsShort(state);
  const pulse = short && o.gapBeforeDelivery;
  const title = o
    ? [
        ...stockLines(o, state.ops.month),
        ...(short ? ['Order more now: a batch ordered next month may land too late'] : []),
      ].join('\n')
    : 'No stock ordered yet';
  return (
    <div className="stat" title={title}>
      <span className="stat-label">Stock</span>
      <span className={`stat-value ${short ? 'warn' : ''} ${pulse ? 'pulse' : ''}`}>
        {o ? num(o.shelf) : 'None'}
        {o && <small className="stat-small"> · {coverText(o)}</small>}
      </span>
    </div>
  );
}
