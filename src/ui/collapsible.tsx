import { useId, useState, type ReactNode } from 'react';
import { isOpen, writeOpen, type Choice } from './disclosure';

/** `localStorage`, or nothing when the browser refuses access to it. */
function browserStore(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Whether the section `key` is open, and a setter that remembers the player's choice. */
function useOpen(key: string, fallback: boolean): [boolean, (open: boolean) => void] {
  const [choice, setChoice] = useState<Choice | null>(null);
  const store = browserStore();
  return [
    isOpen(store, key, fallback, choice),
    (open) => {
      setChoice({ key, open });
      if (store) writeOpen(store, key, open);
    },
  ];
}

/**
 * A section the player can fold away. Closed, it shows its label and an optional one-line
 * summary; open, its children. Closed children stay mounted, so state inside them (a picked
 * month, an expanded list) survives folding. The choice is remembered in this browser.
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
        {children}
      </div>
    </div>
  );
}
