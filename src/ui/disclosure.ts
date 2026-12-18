/** Open or closed, per collapsible section, remembered across games in the browser. */

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const PREFIX = 'runway.open.';

/**
 * The player's last choice for a section, or `fallback` when they have not chosen. Blocked
 * storage (browsers throw when site data is off) counts as no choice.
 */
export function readOpen(store: Store, key: string, fallback: boolean): boolean {
  let v: string | null;
  try {
    v = store.getItem(PREFIX + key);
  } catch {
    return fallback;
  }
  return v === '1' ? true : v === '0' ? false : fallback;
}

/** Remembers the player's choice; with storage blocked it lasts only until the page reloads. */
export function writeOpen(store: Store, key: string, open: boolean): void {
  try {
    store.setItem(PREFIX + key, open ? '1' : '0');
  } catch {
    // Nowhere to keep it: the section still opens and closes, it just forgets on reload.
  }
}
