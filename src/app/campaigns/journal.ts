/**
 * The party Journal's logic (models/journal.model.ts): the events' wording and document ids,
 * and what may be written. Pure; services/journal-backend.ts sends it.
 */
import {
  EnemyDetails,
  EnemyInitiativeEntry,
  JOURNAL_TEXT_MAX,
  JOURNAL_TITLE_MAX,
  JournalText,
  NewJournalEvent,
  Offer,
  WrittenEntry,
} from '../models';
import type { EnemyUpdate } from './enemy-actions';

/** What an event says to the party. */
export function eventText(e: NewJournalEvent): string {
  const who = e.characterName ?? 'A character';
  switch (e.event) {
    case 'joined':
      return `${who} joined the campaign.`;
    case 'left':
      return `${who} left the campaign.`;
    case 'removed':
      return `${who} is no longer in the campaign.`;
    case 'level':
      return `${who} reached level ${e.data.level}.`;
    case 'item': {
      const { name, quantity } = e.data;
      return `${who} accepted ${quantity > 1 ? `${quantity}× ` : ''}${name} from the DM.`;
    }
    case 'encounterStarted':
      return 'An encounter started.';
    case 'encounterEnded':
      return 'The encounter ended.';
    case 'defeated':
      return `${e.data.name ?? `Enemy ${e.data.enemyNo}`} was defeated.`;
    case 'trade':
      return `${who} and ${e.data.withName || 'another character'} completed a trade.`;
    default:
      // Posted by a newer version of the app than this tab.
      return 'Something happened.';
  }
}

// Events with a fixed document id: posting one again would be an update, which the rules
// refuse, so each is posted once.
export const levelEventId = (characterId: string, level: number) => `level-${characterId}-${level}`;
export const itemEventId = (offerId: string) => `item-${offerId}`;
export const defeatedEventId = (entryId: string) => `defeated-${entryId}`;

/** The event for an accepted offer, or null when the DM offered it quietly. */
export function itemEvent(
  offerId: string,
  offer: Pick<Offer, 'characterId' | 'characterName' | 'item' | 'quantity' | 'quiet'>,
): NewJournalEvent | null {
  if (offer.quiet) return null;
  return {
    event: 'item',
    characterId: offer.characterId,
    characterName: offer.characterName,
    data: { offerId, name: offer.item.name, quantity: offer.quantity },
  };
}

/**
 * Whether a change defeats an enemy: it dies, or it is removed at 0 Health. Falling
 * unconscious doesn't count, and neither does a change to one already dead.
 */
export function isDefeat(before: Pick<EnemyDetails, 'state'>, change: EnemyUpdate): boolean {
  if (change.kind === 'remove') return true;
  return change.details.state === 'dead' && before.state !== 'dead';
}

/**
 * The event for a defeated enemy, from its public entry only: hidden, it is "Enemy 3", and its
 * real name, type and colour never reach the Journal.
 */
export function defeatedEvent(
  entryId: string,
  entry: Pick<EnemyInitiativeEntry, 'name' | 'enemyNo'>,
): NewJournalEvent {
  return {
    event: 'defeated',
    characterId: null,
    characterName: null,
    data: { entryId, name: entry.name, enemyNo: entry.enemyNo },
  };
}

/** What stops an entry from being saved, or null. */
export function journalProblem({ title, text }: Pick<JournalText, 'title' | 'text'>) {
  if (!text.trim()) return 'Write something first';
  if (title.trim().length > JOURNAL_TITLE_MAX)
    return `Keep the title to ${JOURNAL_TITLE_MAX} characters`;
  if (text.trim().length > JOURNAL_TEXT_MAX)
    return `Keep the text to ${JOURNAL_TEXT_MAX} characters`;
  return null;
}

export const cleanJournalText = (t: JournalText): JournalText => ({
  title: t.title.trim(),
  text: t.text.trim(),
  secret: t.secret,
});

/** Changed after it was written (revealing alone doesn't count: it keeps its date). */
export function isEdited(e: Pick<WrittenEntry, 'createdAt' | 'updatedAt'>): boolean {
  return !!e.createdAt && !!e.updatedAt && e.updatedAt.getTime() > e.createdAt.getTime();
}
