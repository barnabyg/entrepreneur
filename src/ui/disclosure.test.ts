import { describe, expect, it } from 'vitest';
import { isOpen, readOpen, writeOpen } from './disclosure';

/** An in-memory stand-in with the same string-only contract as `localStorage`. */
function memory(): Pick<Storage, 'getItem' | 'setItem'> {
  const items = new Map<string, string>();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => {
      items.set(k, v);
    },
  };
}

describe('remembered open sections', () => {
  it('reads back what the player chose', () => {
    const store = memory();
    writeOpen(store, 'cash-details', true);
    writeOpen(store, 'news', false);
    expect(readOpen(store, 'cash-details', false)).toBe(true);
    expect(readOpen(store, 'news', true)).toBe(false);
  });

  it("uses the section's default until the player chooses", () => {
    const store = memory();
    expect(readOpen(store, 'funding', true)).toBe(true);
    expect(readOpen(store, 'funding', false)).toBe(false);
  });

  it('ignores a value it did not write', () => {
    const store = memory();
    store.setItem('runway.open.funding', 'yes please');
    expect(readOpen(store, 'funding', true)).toBe(true);
    expect(readOpen(store, 'funding', false)).toBe(false);
  });

  it("lets this visit's choice win, but only for the key it was made for", () => {
    const store = memory();
    writeOpen(store, 'funding-routes:calm', false);
    expect(
      isOpen(store, 'funding-routes:calm', true, { key: 'funding-routes:calm', open: true }),
    ).toBe(true);
    // Closed while things were calm, then runway runs short: the urgent default applies again.
    expect(
      isOpen(store, 'funding-routes:urgent', true, { key: 'funding-routes:calm', open: false }),
    ).toBe(true);
    expect(isOpen(store, 'funding-routes:calm', true, null)).toBe(false);
  });

  it('carries on with defaults when the browser blocks storage', () => {
    // Browsers throw SecurityError from storage when site data is blocked.
    const blocked: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    };
    expect(() => {
      writeOpen(blocked, 'news', true);
    }).not.toThrow();
    expect(readOpen(blocked, 'news', false)).toBe(false);
  });
});
