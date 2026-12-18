import { useId, useState, type ReactNode } from 'react';
import { readOpen, writeOpen } from './disclosure';

/** `localStorage`, or nothing when the browser refuses access to it. */
function browserStore(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Whether the section `key` is open: the player's choice this visit, else their remembered
 * choice, else `fallback`. The fallback is read every render, so a section can open itself when
 * the game reaches it, until the player says otherwise.
 */
function useOpen(key: string, fallback: boolean): [boolean, (open: boolean) => void] {
  const [choice, setChoice] = useState<boolean | null>(null);
  const store = browserStore();
  const open = choice ?? (store ? readOpen(store, key, fallback) : fallback);
  return [
    open,
    (next) => {
      setChoice(next);
      if (store) writeOpen(store, key, next);
    },
  ];
}

/**
 * A section the player can fold away. Closed, it shows its label and an optional one-line
 * summary; open, its children. The choice is remembered in this browser.
 */
export function Collapsible({
  storageKey,
  label,
  summary,
  defaultOpen = false,
  children,
}: {
  storageKey: string;
  label: string;
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useOpen(storageKey, defaultOpen);
  const bodyId = useId();
  return (
    <div className={`collapsible ${open ? 'open' : ''}`}>
      <button
        type="button"
        className="collapsible-toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span className="collapsible-chevron" aria-hidden="true">
          ▸
        </span>
        <span className="collapsible-label">{label}</span>
        {!open && summary !== undefined && <span className="hint">{summary}</span>}
      </button>
      <div id={bodyId} className="collapsible-body" hidden={!open}>
        {open && children}
      </div>
    </div>
  );
}
