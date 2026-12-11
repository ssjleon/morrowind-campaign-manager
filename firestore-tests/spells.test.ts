/**
 * Learning spells on the Spellbook page (Buy and Add): known spells, gold and the 'spell'
 * journal entry in one batch, as Spellbook.learn() writes it (learnSpell -> learnWrite ->
 * CharacterBackend.learnSpell).
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { learnWrite } from '../src/app/pages/spellbook/logic/spell-actions';
import { testData } from '../src/app/pages/character-creation/logic/testing';
import { Character, Spell, WithId } from '../src/app/models';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, resetDatabase, signInAs } from './emulator';
import { ALICE, createActiveCharacter, learnOnSpellbook, MALLORY } from './fixtures';
import { giveGold } from './sheet';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();

/** A Novice Destruction spell the character doesn't know yet, at most `maxPrice`. */
function newNovice(character: Character, maxPrice = Infinity): Spell {
  const known = new Set(character.knownSpells.map((k) => k.spellId));
  const spell = testData.spells.spells.find(
    (s) =>
      s.school === 'Destruction' && s.levelRank === 1 && !known.has(s.id) && s.price <= maxPrice,
  );
  if (!spell) throw new Error('No affordable Novice Destruction spell');
  return spell;
}

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

describe('the Spellbook', () => {
  it('Buy: the spell is known, its price comes off the gold', async () => {
    const character = await giveGold(backend, await createActiveCharacter(backend), 500);
    const spell = newNovice(character, character.gold);
    const after = await learnOnSpellbook(backend, character, spell, 'buy');
    expect(after.gold).toBe(character.gold - spell.price);
    expect(after.knownSpells.at(-1)).toEqual({
      spellId: spell.id,
      source: 'bought',
      pricePaid: spell.price,
    });
  });

  it('Add: free, without pricePaid', async () => {
    const character = await createActiveCharacter(backend);
    const spell = newNovice(character);
    const after = await learnOnSpellbook(backend, character, spell, 'add');
    expect(after.gold).toBe(character.gold);
    expect(after.knownSpells.at(-1)).toEqual({ spellId: spell.id, source: 'added' });
  });

  it('several spells in a row', async () => {
    let character: WithId<Character> = await createActiveCharacter(backend);
    for (let i = 0; i < 5; i++) {
      character = await learnOnSpellbook(backend, character, newNovice(character), 'add');
    }
    expect(character.knownSpells.filter((k) => k.source === 'added')).toHaveLength(5);
  });

  it("refuses learning for someone else's character, and gold below 0", async () => {
    const character = await createActiveCharacter(backend);
    const spell = newNovice(character);
    const learned = {
      knownSpells: [...character.knownSpells, { spellId: spell.id, source: 'added' as const }],
      gold: character.gold,
      log: { kind: 'spell' as const, text: 'Mallory learned it', detail: null, flag: null },
    };
    signInAs(MALLORY);
    const theirs = learnWrite(character, learned, MALLORY);
    await assertFails(backend.learnSpell(character.id, theirs.playState, theirs.log));

    signInAs(ALICE);
    const broke = learnWrite(character, { ...learned, gold: -1 }, ALICE);
    await assertFails(backend.learnSpell(character.id, broke.playState, broke.log));
    const fine = learnWrite(character, learned, ALICE);
    await assertSucceeds(backend.learnSpell(character.id, fine.playState, fine.log));
  });
});
