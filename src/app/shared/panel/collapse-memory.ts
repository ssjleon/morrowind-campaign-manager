/**
 * Remembers which blocks are collapsed, per block (not per character), in localStorage: this
 * browser only, nothing goes to Firestore. Storage can be blocked (private mode, settings):
 * then every block starts open and nothing is kept.
 */
const PREFIX = 'sheet-collapsed:';

export function isCollapsed(block: string): boolean {
  try {
    return localStorage.getItem(PREFIX + block) === '1';
  } catch {
    return false;
  }
}

export function storeCollapsed(block: string, collapsed: boolean): void {
  try {
    if (collapsed) localStorage.setItem(PREFIX + block, '1');
    else localStorage.removeItem(PREFIX + block);
  } catch {
    // Storage blocked or full: the block just isn't remembered.
  }
}

/** Drops keys of blocks that no longer exist, so a later block with that name starts open. */
export function forgetCollapsed(blocks: readonly string[]): void {
  try {
    for (const block of blocks) localStorage.removeItem(PREFIX + block);
  } catch {
    // Storage blocked: nothing was stored either.
  }
}
