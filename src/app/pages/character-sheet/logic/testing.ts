/**
 * Test helpers for the character sheet: the real rules data and finished characters.
 * Only specs import this file, so the JSON never reaches the app bundle.
 */
import armorJson from '../../../../../public/data/armor.json';
import classesJson from '../../../../../public/data/classes.json';
import itemsJson from '../../../../../public/data/items.json';
import rulesJson from '../../../../../public/data/rules.json';
import weaponsJson from '../../../../../public/data/weapons.json';
import {
  ArmorData,
  Character,
  ClassesData,
  CreationChoices,
  InventoryItem,
  ItemsData,
  LevelEntry,
  RulesData,
  WeaponsData,
  WithId,
} from '../../../models';
import { buildCharacter } from '../../character-creation/logic/finish';
import { completeChoices, testData } from '../../character-creation/logic/testing';
import { buildCatalog, CatalogIndex, indexCatalog } from '../../../rules/catalog';
import { SheetData, SheetState } from './derive';

export const sheetData: SheetData = {
  ...testData,
  weapons: weaponsJson as WeaponsData,
  armor: armorJson as ArmorData,
  rules: rulesJson as unknown as RulesData,
  casterTracks: (classesJson as unknown as ClassesData).casterTracks,
  shouts: (classesJson as unknown as ClassesData).shouts,
};

/**
 * A finished level 1 character. The default is the creation fixture: a High Elf male Mage
 * born under The Mage, every attribute 12.
 */
export function testCharacter(
  choices: Partial<CreationChoices> = {},
  overrides: Partial<Character> = {},
): WithId<Character> {
  return {
    ...buildCharacter(completeChoices(choices), 'alice', testData),
    id: 'char-1',
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

/**
 * A level history up to `level` (keys "2" ... "<level>"): average health rolls, and `picks`
 * merged into the entries by level, e.g. { 3: { subclassId: 'wizard' }, 4: { asi } }.
 */
export function historyTo(
  level: number,
  picks: Record<number, Partial<LevelEntry>> = {},
  health = 5,
): Record<string, LevelEntry> {
  const history: Record<string, LevelEntry> = {};
  for (let l = 2; l <= level; l++) {
    history[String(l)] = {
      health: { method: 'manual', value: health },
      asi: null,
      subclassId: null,
      tale: null,
      choices: {},
      ...picks[l],
    };
  }
  return history;
}

/** A Nord Warrior born under The Warrior (Warwyrd 3), Sword and Board. */
export function testWarrior(overrides: Partial<Character> = {}): WithId<Character> {
  return testCharacter(
    {
      raceId: 'nord',
      classId: 'warrior',
      fightingStyle: 'Sword and Board',
      birthsignId: 'the-warrior',
      birthsignRoll: { method: 'rolled', value: 3 },
      chosenSkillProficiencies: ['acrobatics', 'lore'],
    },
    overrides,
  );
}

/** A Nord Barbarian of this level, with the first skills on the class's list. */
export function testBarbarian(
  level: number,
  overrides: Partial<Character> = {},
): WithId<Character> {
  const { options, choose } = sheetData.classes.find(
    (c) => c.id === 'barbarian',
  )!.skillProficiencies;
  return testCharacter(
    {
      name: 'Manami',
      raceId: 'nord',
      classId: 'barbarian',
      chosenSkillProficiencies: options.slice(0, choose),
    },
    { level, levelHistory: historyTo(level), ...overrides },
  );
}

/** A character of any class and race at this level, with the first skills on the class's list. */
export function testOf(
  classId: string,
  raceId: string,
  level: number,
  picks: Record<number, Partial<LevelEntry>> = {},
  overrides: Partial<Character> = {},
): WithId<Character> {
  const cls = sheetData.classes.find((c) => c.id === classId)!;
  const { options, choose } = cls.skillProficiencies;
  const skills = options.slice(0, choose);
  const one = cls.levelOneChoice;
  return testCharacter(
    {
      name: 'Manami',
      raceId,
      classId,
      chosenSkillProficiencies: skills,
      fightingStyle: one?.kind === 'fightingStyle' ? one.options[0].name : null,
      expertiseSkillIds: one?.kind === 'expertise' ? skills.slice(0, 2) : [],
    } as Partial<CreationChoices>,
    { level, levelHistory: historyTo(level, picks), ...overrides },
  );
}

/** The play state saved on a character. */
export function stateOf(character: Character): SheetState {
  const { resources, gold, knownSpells, attributeDamage, effects, conditions, powerUses, notes } =
    character;
  return {
    resources,
    gold,
    knownSpells,
    attributeDamage,
    effects,
    conditions,
    powerUses,
    notes,
    learnedIngredientEffects: character.learnedIngredientEffects ?? {},
    weaponPoisons: character.weaponPoisons ?? {},
    addedDefenses: character.addedDefenses ?? [],
    activeFeatures: character.activeFeatures ?? {},
    tempHealth: character.tempHealth ?? 0,
    deathSaves: character.deathSaves ?? { successes: 0, failures: 0, massive: false },
  };
}

/** The whole Armory catalog, items.json included. */
export const itemsData = itemsJson as unknown as ItemsData;
export const fullCatalog: CatalogIndex = indexCatalog(
  buildCatalog(sheetData.weapons, sheetData.armor, itemsData),
);

let nextItem = 0;
/** An inventory entry with a made-up id: one unequipped, added item unless overridden. */
export function item(
  catalogId: string,
  overrides: Partial<InventoryItem> = {},
): WithId<InventoryItem> {
  return {
    catalogId,
    quantity: 1,
    equipped: false,
    acquiredBy: 'added',
    pricePaid: null,
    usesSpent: 0,
    charge: null,
    soul: null,
    customName: null,
    customEnchantment: null,
    brew: null,
    addedAt: null,
    ...overrides,
    id: `item-${++nextItem}`,
  };
}
