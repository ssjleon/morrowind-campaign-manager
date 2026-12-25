/**
 * Remembers the last tab chosen in a tab block, per character, in localStorage (this
 * browser only; nothing goes to Firestore). Storage can be blocked (private mode, settings):
 * then the first tab is used and nothing is kept.
 */

import { computed, effect, linkedSignal, Signal, WritableSignal } from '@angular/core';

/** e.g. "sheet-tab:abc123:skills". */
export function tabMemoryKey(characterId: string, block: string): string {
  return `sheet-tab:${characterId}:${block}`;
}

/** The arrows or bolts last picked for a weapon: "sheet-ammo:abc123:<item id>". */
export function ammoMemoryKey(characterId: string, weapon: string): string {
  return `sheet-ammo:${characterId}:${weapon}`;
}

/** What is stored, or null (also when storage is blocked). */
export function storedTab(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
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

/**
 * The selected tab of a block whose tabs can come and go: the remembered one at first, then
 * the player's pick (remembered again). If its tab goes away (levelling down), the first tab.
 * Call it where inject() works (a field of the component).
 */
export function rememberedSelection(
  key: string,
  tabs: Signal<readonly { id: string }[]>,
): WritableSignal<string> {
  // Only changes when a tab comes or goes, not when a count does.
  const ids = computed(() => tabs().map((t) => t.id), { equal: (a, b) => a.join() === b.join() });
  const selected = linkedSignal<string[], string>({
    source: ids,
    computation: (now, previous) =>
      previous && now.includes(previous.value)
        ? previous.value
        : rememberedTab(key, now, now[0] ?? ''),
  });
  effect(() => storeTab(key, selected()));
  return selected;
}

export function storeTab(key: string, id: string): void {
  try {
    localStorage.setItem(key, id);
  } catch {
    // Storage blocked or full: the tab just isn't remembered.
  }
}
