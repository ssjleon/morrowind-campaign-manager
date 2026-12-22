import { EnemyDetails, NewJournalEvent } from '../models';
import { EnemyUpdate } from './enemy-actions';
import {
  cleanJournalText,
  defeatedEvent,
  eventText,
  isDefeat,
  isEdited,
  itemEvent,
  journalProblem,
} from './journal';

const about = { characterId: 'c1', characterName: 'Manami' };
const nobody = { characterId: null, characterName: null };

describe('party Journal events', () => {
  it('are worded from their facts', () => {
    const texts: [NewJournalEvent, string][] = [
      [{ event: 'joined', ...about, data: {} }, 'Manami joined the campaign.'],
      [{ event: 'left', ...about, data: {} }, 'Manami left the campaign.'],
      [{ event: 'removed', ...about, data: {} }, 'Manami is no longer in the campaign.'],
      [{ event: 'level', ...about, data: { level: 5 } }, 'Manami reached level 5.'],
      [
        { event: 'item', ...about, data: { offerId: 'o', name: 'Wolf Pelt', quantity: 1 } },
        'Manami accepted Wolf Pelt from the DM.',
      ],
      [
        { event: 'item', ...about, data: { offerId: 'o', name: 'Iron Arrow', quantity: 20 } },
        'Manami accepted 20× Iron Arrow from the DM.',
      ],
      [{ event: 'encounterStarted', ...nobody, data: {} }, 'An encounter started.'],
      [{ event: 'encounterEnded', ...nobody, data: {} }, 'The encounter ended.'],
    ];
    for (const [event, text] of texts) expect(eventText(event)).toBe(text);
    // From a newer version of the app.
    expect(eventText({ event: 'married' } as unknown as NewJournalEvent)).toBe(
      'Something happened.',
    );
  });

  it('a hidden enemy is only its number: no name, type or colour anywhere in the event', () => {
    // The public entry as the DM's app holds it, with everything the DM knows next to it.
    const hidden = {
      name: null,
      enemyNo: 3,
      kind: 'enemy',
      color: null,
      baseName: 'Dagoth Ur',
      sourceKey: 'npc:dagoth-ur',
    };
    const event = defeatedEvent('e1', hidden);
    expect(event.data).toEqual({ entryId: 'e1', name: null, enemyNo: 3 });
    expect(eventText(event)).toBe('Enemy 3 was defeated.');
    expect(JSON.stringify(event)).not.toMatch(/dagoth|npc|color/i);
  });

  it('a shown enemy has the name players already see', () => {
    expect(eventText(defeatedEvent('e1', { name: 'Kagouti 2', enemyNo: 4 }))).toBe(
      'Kagouti 2 was defeated.',
    );
  });

  it('counts dying and being removed at 0 Health as defeated, once', () => {
    const to = (state: string) =>
      ({ kind: 'update', details: { state }, entry: {}, summary: '' }) as unknown as EnemyUpdate;
    const alive = { state: 'alive' } as EnemyDetails;
    expect(isDefeat(alive, to('dead'))).toBe(true);
    expect(isDefeat({ state: 'unconscious' }, to('dead'))).toBe(true);
    // Older enemies have no state yet.
    expect(isDefeat({}, to('dead'))).toBe(true);
    expect(isDefeat(alive, { kind: 'remove', summary: '' })).toBe(true);
    expect(isDefeat(alive, to('unconscious'))).toBe(false);
    expect(isDefeat(alive, to('alive'))).toBe(false);
    expect(isDefeat({ state: 'dead' }, to('dead'))).toBe(false);
  });

  it('announces accepted offers, older ones too, but not quiet ones', () => {
    const offer = {
      ...about,
      item: { catalogId: 'x', name: 'Wolf Pelt', custom: null },
      quantity: 2,
    };
    const told = {
      event: 'item',
      ...about,
      data: { offerId: 'o1', name: 'Wolf Pelt', quantity: 2 },
    };
    expect(itemEvent('o1', { ...offer, quiet: false })).toEqual(told);
    expect(itemEvent('o1', offer)).toEqual(told);
    expect(itemEvent('o1', { ...offer, quiet: true })).toBeNull();
  });
});

describe('written entries', () => {
  it('need text and keep to the limits', () => {
    expect(journalProblem({ title: 'A', text: '  ' })).toBe('Write something first');
    expect(journalProblem({ title: 'x'.repeat(101), text: 'a' })).toContain('100');
    expect(journalProblem({ title: '', text: 'x'.repeat(10001) })).toContain('10000');
    expect(journalProblem({ title: '', text: 'a' })).toBeNull();
    // Only the three typed fields, trimmed.
    const typed = { title: ' A ', text: ' b\n', secret: true, id: 'x' };
    expect(cleanJournalText(typed)).toEqual({ title: 'A', text: 'b', secret: true });
  });

  it('are edited only when changed after they were written', () => {
    const [a, b] = [new Date(1), new Date(2)];
    expect(isEdited({ createdAt: a, updatedAt: new Date(1) })).toBe(false);
    expect(isEdited({ createdAt: a, updatedAt: b })).toBe(true);
    expect(isEdited({ createdAt: null, updatedAt: b })).toBe(false);
  });
});
