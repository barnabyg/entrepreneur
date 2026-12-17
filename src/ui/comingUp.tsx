import type { GameState } from '../engine/state';
import { upcoming, type UpcomingItem, type UpcomingKind } from '../engine/upcoming';
import { gbpK, monthsAway } from './format';

/** A short tag per kind. A `Record` so a new kind in the engine fails to compile until it has one. */
const KIND_TAG: Record<UpcomingKind, { tag: string; tone: string }> = {
  application: { tag: 'Funding', tone: 'funding' },
  research: { tag: 'Research', tone: 'research' },
  prototype: { tag: 'Prototype', tone: 'build' },
  tooling: { tag: 'Tooling', tone: 'build' },
  stock: { tag: 'Stock', tone: 'stock' },
  upgrade: { tag: 'Upgrade', tone: 'build' },
  campaign: { tag: 'Crowdfund', tone: 'funding' },
  boost: { tag: 'Boost', tone: 'research' },
  tax: { tag: 'Tax', tone: 'bill' },
  vat: { tag: 'VAT', tone: 'bill' },
  loan: { tag: 'Loan', tone: 'bill' },
  investor: { tag: 'Investor', tone: 'funding' },
};

/** "End of month 8 · in 2 months": the shared end-time words, as a group heading. */
export function When({ month, now }: { month: number; now: number }) {
  return (
    <span className="when">
      End of month <strong>{month}</strong>{' '}
      <span className="when-rel">({monthsAway(month, now)})</span>
    </span>
  );
}

function groupByMonth(items: UpcomingItem[]): [number, UpcomingItem[]][] {
  const groups = new Map<number, UpcomingItem[]>();
  for (const item of items) groups.set(item.month, [...(groups.get(item.month) ?? []), item]);
  return [...groups];
}

/** Every pending timed thing, grouped by the month it resolves. */
export function ComingUp({ state }: { state: GameState }) {
  const items = upcoming(state);
  return (
    <section className="card coming-up" aria-label="Coming up">
      <h2>Coming up</h2>
      {items.length === 0 ? (
        <span className="hint">Nothing pending. Research, orders and bills appear here.</span>
      ) : (
        <ol className="coming-list">
          {groupByMonth(items).map(([month, group]) => (
            <li key={month}>
              <When month={month} now={state.ops.month} />
              <ul>
                {group.map((item, i) => {
                  const k = KIND_TAG[item.kind];
                  return (
                    <li key={`${item.kind}-${String(i)}`} className="coming-item">
                      <span className={`coming-tag ${k.tone}`}>{k.tag}</span>
                      <span className="coming-label">{item.label}</span>
                      {item.amount !== undefined && item.amount > 0 && (
                        <span className="coming-amount">
                          {item.estimated ? '~' : ''}
                          {gbpK(item.amount)}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
