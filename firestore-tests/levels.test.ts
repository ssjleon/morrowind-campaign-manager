/**
 * Levelling up and down: the level fields, the play state and the 'level' journal entry in
 * one batch, built by the app's own level wizard (levelUpResult / levelDownResult, then
 * levelWrite, as SheetStore.changeLevel does) and written by its CharacterBackend.
 */
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, getDocs } from 'firebase/firestore';
import { Character, CreationChoices, LevelEntry, WithId } from '../src/app/models';
import {
  DraftEntry,
  LevelChange,
  LevelInput,
  levelDownResult,
  levelUpResult,
} from '../src/app/pages/character-sheet/logic/level-wizard';
import {
  ActionResult,
  castSpell,
  settle,
  takeLongRest,
} from '../src/app/pages/character-sheet/logic/actions';
import { buy } from '../src/app/pages/character-sheet/logic/armory-actions';
import { deriveSheet } from '../src/app/pages/character-sheet/logic/derive';
import { levelWrite } from '../src/app/pages/character-sheet/logic/level-write';
import { sheetData, stateOf } from '../src/app/pages/character-sheet/logic/testing';
import { CharacterBackend } from '../src/app/services/character-backend';
import { closeAll, resetDatabase, signInAs } from './emulator';
import {
  ALICE,
  classChoices,
  createActiveCharacter,
  learnOnSpellbook,
  MALLORY,
  readCharacter,
} from './fixtures';
import { testData } from '../src/app/pages/character-creation/logic/testing';
import { fillDrafts } from './level-drafts';
import { commit, entry } from './sheet';
import { createCampaign, join } from './campaign-fixtures';

vi.mock('../src/app/core/firebase', async () => (await import('./emulator')).emulatorFirebase);

const backend = new CharacterBackend();

function inputOf(character: Character): LevelInput {
  return { character, state: stateOf(character), items: [], data: sheetData };
}

function changeOf(result: LevelChange | { problem: string }): LevelChange {
  if ('problem' in result) throw new Error(result.problem);
  return result;
}

/** What SheetStore.changeLevel writes for a level change. */
function saveLevel(character: WithId<Character>, change: LevelChange): Promise<void> {
  const { save, log } = levelWrite(character, stateOf(character), change, ALICE);
  return backend.saveLevel(character.id, save, log);
}

async function levelUp(
  character: WithId<Character>,
  to: number,
  picks: Record<number, Partial<DraftEntry>> = {},
): Promise<WithId<Character>> {
  const input = inputOf(character);
  const change = changeOf(levelUpResult(input, fillDrafts(input, to, picks)));
  await assertSucceeds(saveLevel(character, change));
  return readCharacter(backend, character.id);
}

async function levelDown(character: WithId<Character>, to: number): Promise<WithId<Character>> {
  const change = changeOf(levelDownResult(inputOf(character), to));
  await assertSucceeds(saveLevel(character, change));
  return readCharacter(backend, character.id);
}

async function journal(id: string): Promise<string[]> {
  const db = await (await import('./emulator')).emulatorFirebase.firestore();
  const snapshot = await getDocs(collection(db, 'characters', id, 'log'));
  return snapshot.docs.map((d) => d.data()['text'] as string);
}

/**
 * The reported case: a High Elf Mage (The Mage) from 1 to 5, health rolled at 2-5,
 * Wizard at 3 with Arcane Devotion (Alteration, Destruction), an ASI pair at 4
 * (Agility +1, Strength +1), School Focus at 5 (Destruction).
 */
const MAGE_1_TO_5: Record<number, Partial<DraftEntry>> = {
  2: { health: { method: 'rolled', value: 4 } },
  3: {
    health: { method: 'rolled', value: 6 },
    subclassId: 'wizard',
    choices: { 'arcane-devotion': ['Alteration', 'Destruction'] },
  },
  4: {
    health: { method: 'rolled', value: 1 },
    asi: { kind: 'pair', attributes: ['agility', 'strength'] },
  },
  5: { health: { method: 'rolled', value: 5 }, choices: { 'school-focus': ['Destruction'] } },
};

/** Every class, with valid creation choices (skills, Fighting Style, Thief expertise). */
const CLASSES: [string, Partial<CreationChoices>][] = testData.classes.map((c) => [
  c.id,
  classChoices(c.id),
]);

beforeEach(async () => {
  await resetDatabase();
  signInAs(ALICE);
});
afterAll(closeAll);

describe('levelling up', () => {
  it('High Elf Mage 1 -> 5: Wizard, Arcane Devotion, an ASI pair, School Focus (the reported case)', async () => {
    const character = await createActiveCharacter(backend);
    const saved = await levelUp(character, 5, MAGE_1_TO_5);
    expect(saved.level).toBe(5);
    expect(Object.keys(saved.levelHistory).sort()).toEqual(['2', '3', '4', '5']);
    expect(saved.levelHistory['3']).toMatchObject({
      subclassId: 'wizard',
      choices: { 'arcane-devotion': ['Alteration', 'Destruction'] },
    });
    expect(saved.levelHistory['4'].asi).toEqual({
      kind: 'pair',
      attributes: ['agility', 'strength'],
    });
    expect(saved.levelHistory['5'].choices).toEqual({ 'school-focus': ['Destruction'] });
    expect((await journal(character.id)).some((t) => t.includes('reached level 5'))).toBe(true);
  });

  it('one level at a time, 1 -> 20, learning spells on the Spellbook for Spell Mastery', async () => {
    let character = await createActiveCharacter(backend);
    for (let level = 2; level <= 20; level++) {
      if (level === 17) {
        // Spell Mastery picks an Apprentice and a Journeyman spell the Wizard knows, from
        // the devoted schools (Alteration, Destruction).
        const known = new Set(character.knownSpells.map((k) => k.spellId));
        const pick = (rank: string) =>
          testData.spells.spells.find(
            (s) => s.school === 'Destruction' && s.level === rank && !known.has(s.id),
          )!;
        character = await learnOnSpellbook(backend, character, pick('Apprentice'), 'add');
        character = await learnOnSpellbook(backend, character, pick('Journeyman'), 'add');
      }
      character = await levelUp(character, level, level <= 5 ? MAGE_1_TO_5 : {});
    }
    expect(character.level).toBe(20);
    expect(Object.keys(character.levelHistory)).toHaveLength(19);
    expect(Object.keys(character.levelHistory['17'].choices)).toEqual(['spell-mastery']);
  });

  // The worst case for the 1000-expression limit: 19 new entries checked in one request.
  it.each(CLASSES)('%s: 1 -> 20 in one go', async (_, choices) => {
    const character = await createActiveCharacter(backend, choices);
    const saved = await levelUp(character, 20);
    expect(saved.level).toBe(20);
    expect(Object.keys(saved.levelHistory)).toHaveLength(19);
  });

  it.each([
    ['barbarian', 'tongue'],
    ['monk', 'graybeard'],
    ['mage', 'healer'],
    ['sorcerer', 'enchanter'],
    ['assassin', 'agent'],
    ['archer', 'scout'],
  ])('%s (%s): 1 -> 20 in one go, with its specialty choices', async (classId, subclassId) => {
    const choices = CLASSES.find(([id]) => id === classId)![1];
    // Only Nords can be a Tongue or a Graybeard.
    const nord = subclassId === 'tongue' || subclassId === 'graybeard';
    const character = await createActiveCharacter(backend, {
      ...choices,
      ...(nord ? { raceId: 'nord' } : {}),
    });
    const saved = await levelUp(character, 20, { 3: { subclassId } });
    expect(saved.levelHistory['3'].subclassId).toBe(subclassId);
  });

  it('a character finished by an older app (with the four old level fields) loses them', async () => {
    const character = await createActiveCharacter(backend, {}, ALICE, {
      subclassId: null,
      bardTales: [],
      attributeScoreImprovements: [],
      healthRolls: [],
    });
    const saved = (await levelUp(character, 3, MAGE_1_TO_5)) as unknown as Record<string, unknown>;
    expect(saved['level']).toBe(3);
    for (const old of ['subclassId', 'bardTales', 'attributeScoreImprovements', 'healthRolls']) {
      expect(old in saved).toBe(false);
    }
  });
});

// A character in a campaign: the character rules gained the DM branch and the owner's
// leave check; the worst case level writes must still fit the 1000-expression limit.
describe('levelling while in a campaign', () => {
  it.each(CLASSES)('%s: 1 -> 20 in one go and back to 1', async (_, choices) => {
    const campaign = await createCampaign('ABC234', { maxPlayers: 12 });
    signInAs(ALICE);
    const character = await createActiveCharacter(backend, choices);
    await join(character, campaign.id);
    signInAs(ALICE);
    const member = await readCharacter(backend, character.id);
    expect(member.campaignId).toBe(campaign.id);
    const top = await levelUp(member, 20);
    expect(top.level).toBe(20);
    const bottom = await levelDown(top, 1);
    expect(bottom.level).toBe(1);
    expect(Object.keys(bottom.rememberedLevels)).toHaveLength(19);
    expect(bottom.campaignId).toBe(campaign.id);
  });
});

describe('levelling down', () => {
  it('1 -> 20 -> 1 in a campaign with Feather, Burden and bound equipment on', async () => {
    const campaign = await createCampaign('ABC234', { maxPlayers: 12 });
    signInAs(ALICE);
    const character = await createActiveCharacter(backend);
    await join(character, campaign.id);
    signInAs(ALICE);
    await backend.savePlayState(character.id, {
      ...stateOf(character),
      effects: [
        { id: 'a', source: 'x', target: 'carry', kind: 'feather', amount: 9, duration: null },
        { id: 'b', source: 'y', target: 'carry', kind: 'burden', amount: 9, duration: '1 round' },
        { id: 'c', source: 'z', target: 'bound', bound: 'armor', duration: '4 rounds' },
      ],
    });
    const top = await levelUp(await readCharacter(backend, character.id), 20);
    const bottom = await levelDown(top, 1);
    expect(bottom.level).toBe(1);
    expect(bottom.effects).toHaveLength(3);
  });
});

describe('levelling down and back', () => {
  it('5 -> 3 keeps the removed levels in rememberedLevels, and 3 -> 5 takes them back', async () => {
    let character = await levelUp(await createActiveCharacter(backend), 5, MAGE_1_TO_5);
    character = await levelDown(character, 3);
    expect(character.level).toBe(3);
    expect(Object.keys(character.rememberedLevels).sort()).toEqual(['4', '5']);
    character = await levelUp(character, 5);
    expect(character.rememberedLevels).toEqual({});
    expect(character.levelHistory['5'].choices).toEqual({ 'school-focus': ['Destruction'] });
  });

  it('a remembered level taken back with a different pick', async () => {
    let character = await levelUp(await createActiveCharacter(backend), 5, MAGE_1_TO_5);
    character = await levelDown(character, 4);
    character = await levelUp(character, 5, {
      5: { health: { method: 'manual', value: 2 }, choices: { 'school-focus': ['Alteration'] } },
    });
    expect(character.levelHistory['5'].choices).toEqual({ 'school-focus': ['Alteration'] });
  });

  // With the most entries moving in one request: the other worst case for the limit.
  it.each(CLASSES)(
    '%s: 20 -> 1 and back to 20 (every entry moves both ways)',
    async (_, choices) => {
      let character = await levelUp(await createActiveCharacter(backend, choices), 20);
      character = await levelDown(character, 1);
      expect(character.levelHistory).toEqual({});
      expect(Object.keys(character.rememberedLevels)).toHaveLength(19);
      character = await levelUp(character, 20);
      expect(Object.keys(character.levelHistory)).toHaveLength(19);
      expect(character.rememberedLevels).toEqual({});
    },
  );
});

describe('the rules refuse a bad level change', () => {
  const good: LevelEntry = {
    health: { method: 'rolled', value: 4 },
    asi: null,
    subclassId: null,
    tale: null,
    choices: {},
  };

  async function tryLevels(
    levelHistory: Record<string, unknown>,
    level = 2,
    rememberedLevels: Record<string, unknown> = {},
  ) {
    const character = await createActiveCharacter(backend);
    const change = changeOf(levelUpResult(inputOf(character), fillDrafts(inputOf(character), 2)));
    return saveLevel(character, {
      ...change,
      level,
      levelHistory: levelHistory as Record<string, LevelEntry>,
      rememberedLevels: rememberedLevels as Record<string, LevelEntry>,
    });
  }

  it('accepts a good entry', async () => {
    await assertSucceeds(tryLevels({ '2': good }));
  });

  // Only an entry's shape is checked (see the rules: the 1000-expression limit); its
  // contents are the app's job (rules/levels.ts).
  it.each([
    ['an extra field', { ...good, extra: true }],
    ['a missing field', { health: good.health, asi: null, subclassId: null, tale: null }],
    ['a list instead of an entry', [good]],
  ])('an entry with %s', async (_, entry) => {
    await assertFails(tryLevels({ '2': entry }));
  });

  it('a history that does not match the level', async () => {
    await assertFails(tryLevels({ '2': good }, 3));
  });

  it('a level key out of range', async () => {
    await assertFails(tryLevels({ '21': good }));
  });

  it('a level above 20', async () => {
    const history = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i + 2), good]));
    await assertFails(tryLevels(history, 21));
  });

  it('more remembered levels than there is room for above the level', async () => {
    const remembered = Object.fromEntries(
      Array.from({ length: 19 }, (_, i) => [String(i + 2), good]),
    );
    await assertFails(tryLevels({ '2': good }, 2, remembered));
  });

  it('a bad remembered entry', async () => {
    await assertFails(tryLevels({ '2': good }, 2, { '3': { ...good, extra: 1 } }));
  });

  it("another user's character", async () => {
    const character = await createActiveCharacter(backend);
    const change = changeOf(levelUpResult(inputOf(character), fillDrafts(inputOf(character), 2)));
    signInAs(MALLORY);
    await assertFails(saveLevel(character, change));
  });

  it('an unverified email', async () => {
    const character = await createActiveCharacter(backend);
    const change = changeOf(levelUpResult(inputOf(character), fillDrafts(inputOf(character), 2)));
    signInAs(ALICE, false);
    await assertFails(saveLevel(character, change));
  });
});

/**
 * The race and birthsign percentages were halved, so documents may hold more magicka than the
 * maximum: a High Elf with The Mage saved 48 at level 1 (16 x 3), and the maximum is now 32.
 */
describe('saved magicka above the maximum', () => {
  const OLD = { health: 5, magicka: 48, fatigue: 11, hitDiceSpent: 0 };
  const viewOf = (c: WithId<Character>) => deriveSheet(c, stateOf(c), [], sheetData);

  async function old(): Promise<WithId<Character>> {
    const c = await createActiveCharacter(backend);
    await backend.savePlayState(c.id, { ...stateOf(c), resources: OLD, gold: 50 });
    const saved = await readCharacter(backend, c.id);
    expect(saved.resources).toEqual(OLD);
    return saved;
  }

  async function apply(c: WithId<Character>, result: ActionResult): Promise<WithId<Character>> {
    if ('problem' in result) throw new Error(result.problem);
    await assertSucceeds(backend.savePlayState(c.id, result.state));
    return readCharacter(backend, c.id);
  }

  it('saves the lowered number, casts and rests', async () => {
    let c = await old();
    // What SheetStore does on loading, saved with a note.
    const notes = 'Met Caius.';
    await assertSucceeds(backend.savePlayState(c.id, { ...settle(stateOf(c), viewOf(c)), notes }));
    c = await readCharacter(backend, c.id);
    expect(c.resources).toEqual({ ...OLD, magicka: 32 });

    c = await old();
    const firebite = viewOf(c).spells.find((s) => s.spell.id === 'firebite')!;
    c = await apply(c, castSpell(stateOf(c), viewOf(c), firebite));
    expect(c.resources!.magicka).toBe(27);
    c = await apply(c, takeLongRest(stateOf(c), viewOf(c)));
    expect(c.resources!.magicka).toBe(32);
  });

  it('buys an item', async () => {
    const c = await old();
    const lowered = { ...c, ...settle(stateOf(c), viewOf(c)) };
    const after = await commit(backend, lowered, buy(entry('iron-dagger'), 1, c.gold, c.name));
    expect(after.resources).toEqual({ ...OLD, magicka: 32 });
  });

  it('levels 1 -> 20 -> 1 in one write each', async () => {
    let c = await levelUp(await old(), 20);
    expect(c.resources!.magicka).toBe(viewOf(c).pools.magicka.max);
    c = await levelDown(c, 1);
    expect(c.resources!.magicka).toBe(32);
  });
});
