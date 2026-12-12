/**
 * The initiative tracker of a campaign's encounter: campaigns/{campaignId}/initiative/{entryId}.
 * Not reachable yet: campaigns aren't built. See CLAUDE.md for the planned rules.
 *
 * Players can only add themselves (with the result of an in-app initiative roll) and leave.
 * The DM (later) adds creatures and players who rolled physical dice, and reorders.
 * It is the turn order only: no current turn and no round counter (tracked at the table).
 */
export interface InitiativeEntry {
  kind: 'player' | 'creature';
  /** Display name: the character's or the creature's. */
  name: string;
  /** For players: the character and its owner. null for creatures. */
  characterId: string | null;
  ownerId: string | null;
  /** The initiative result (d20 + Agility mod). */
  value: number;
  /** Set by the DM when reordering; entries sort by value, then by this. */
  tieBreak: number;
  createdAt: Date | null;
}
