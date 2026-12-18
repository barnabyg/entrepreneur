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

/** A choice made by clicking during this visit, and the key it was made for. */
export interface Choice {
  key: string;
  open: boolean;
}

/**
 * Whether section `key` is open: this visit's choice for that same key, else the remembered
 * choice, else `fallback`. A section whose key changes with the game (calm or urgent, say) drops a
 * choice made under the old key, so its new default shows.
 */
export function isOpen(
  store: Store | null,
  key: string,
  fallback: boolean,
  choice: Choice | null,
): boolean {
  if (choice?.key === key) return choice.open;
  return store ? readOpen(store, key, fallback) : fallback;
}

/** Remembers the player's choice; with storage blocked it lasts only until the page reloads. */
export function writeOpen(store: Store, key: string, open: boolean): void {
  try {
    store.setItem(PREFIX + key, open ? '1' : '0');
  } catch {
    // Nowhere to keep it: the section still opens and closes, it just forgets on reload.
  }
}
