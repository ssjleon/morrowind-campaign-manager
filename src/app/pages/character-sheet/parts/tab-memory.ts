/**
 * Remembers the last tab chosen in a tab block, per character, in localStorage (this
 * browser only; nothing goes to Firestore). Storage can be blocked (private mode, settings):
 * then the first tab is used and nothing is kept.
 */

/** e.g. "sheet-tab:abc123:skills". */
export function tabMemoryKey(characterId: string, block: string): string {
  return `sheet-tab:${characterId}:${block}`;
}

/** The stored tab if it is still one of `ids`, else `fallback`. */
export function rememberedTab(key: string, ids: readonly string[], fallback: string): string {
  try {
    const stored = localStorage.getItem(key);
    return stored !== null && ids.includes(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

export function storeTab(key: string, id: string): void {
  try {
    localStorage.setItem(key, id);
  } catch {
    // Storage blocked or full: the tab just isn't remembered.
  }
}
