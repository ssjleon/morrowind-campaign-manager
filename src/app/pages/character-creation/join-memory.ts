/**
 * The join code a new character came with (an invite link's "Create a new character"),
 * kept in localStorage per draft, so it survives a reload and resuming the draft from the
 * dashboard. The request is sent when the character is finished. Storage may be blocked:
 * then the code only lives in the address (?join=).
 */
const key = (draftId: string) => `join-after-create:${draftId}`;

export function rememberJoin(draftId: string, code: string): void {
  try {
    localStorage.setItem(key(draftId), code);
  } catch {
    // Blocked storage: the ?join= in the address still carries it.
  }
}

export function rememberedJoin(draftId: string): string | null {
  try {
    return localStorage.getItem(key(draftId));
  } catch {
    return null;
  }
}

export function forgetJoin(draftId: string): void {
  try {
    localStorage.removeItem(key(draftId));
  } catch {
    // Nothing to forget.
  }
}
