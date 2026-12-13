/**
 * Brings an active character document saved by an older version of the app up to the
 * current shape, so the rest of the app only ever sees `Character`:
 * - `knownSpellIds: string[]` (before the character sheet) becomes `knownSpells`, all
 *   counted as starting spells (only starting spells could be known then).
 * - `conditions: ConditionId[]` becomes objects with a source and a duration.
 * - Missing play-state fields get their defaults.
 * - `subclassId`, `bardTales`, `attributeScoreImprovements` and `healthRolls` (before
 *   levelling, always empty: nobody could level) are dropped; `levelHistory` and
 *   `rememberedLevels` default to {}.
 *
 * The next save writes the new shape (and removes `knownSpellIds`), see SheetStore; the
 * first level change removes the four old level fields (CharacterBackend.saveLevel).
 */
import { AddedCondition, KnownSpell, PlayState } from './character.model';

/** A new character's play state: no damage, no effects or conditions, no powers used, no notes. */
export function defaultPlayState(): PlayState {
  return {
    attributeDamage: {},
    effects: [],
    conditions: [],
    addedDefenses: [],
    powerUses: {},
    notes: '',
    learnedIngredientEffects: {},
    weaponPoisons: {},
    activeFeatures: {},
    tempHealth: 0,
    deathSaves: { successes: 0, failures: 0, massive: false },
  };
}

/** Conditions used to be saved as plain ids, without source and duration. */
function addedConditions(saved: unknown): AddedCondition[] {
  if (!Array.isArray(saved)) return [];
  return (saved as (string | AddedCondition)[]).map((c) =>
    typeof c === 'string'
      ? { id: c as AddedCondition['id'], source: null, duration: null }
      : c,
  );
}

/**
 * Takes the raw document data (Firestore's untyped map) of an active or deleting character
 * and returns it with the current fields. Drafts are returned unchanged.
 */
export function normalizeCharacter<T extends Record<string, unknown>>(data: T): T {
  if (data['status'] === 'draft') return data;
  const {
    knownSpellIds,
    subclassId: _subclassId,
    bardTales: _bardTales,
    attributeScoreImprovements: _improvements,
    healthRolls: _healthRolls,
    ...rest
  } = data as Record<string, unknown>;
  const defaults = defaultPlayState();
  const knownSpells: KnownSpell[] = Array.isArray(rest['knownSpells'])
    ? (rest['knownSpells'] as KnownSpell[])
    : Array.isArray(knownSpellIds)
      ? (knownSpellIds as string[]).map((spellId) => ({ spellId, source: 'starting' }))
      : [];
  return {
    ...rest,
    knownSpells,
    attributeDamage: rest['attributeDamage'] ?? defaults.attributeDamage,
    effects: rest['effects'] ?? defaults.effects,
    conditions: addedConditions(rest['conditions']),
    addedDefenses: rest['addedDefenses'] ?? defaults.addedDefenses,
    powerUses: rest['powerUses'] ?? defaults.powerUses,
    notes: rest['notes'] ?? defaults.notes,
    learnedIngredientEffects: rest['learnedIngredientEffects'] ?? defaults.learnedIngredientEffects,
    weaponPoisons: rest['weaponPoisons'] ?? defaults.weaponPoisons,
    activeFeatures: rest['activeFeatures'] ?? defaults.activeFeatures,
    tempHealth: rest['tempHealth'] ?? defaults.tempHealth,
    deathSaves: rest['deathSaves'] ?? defaults.deathSaves,
    levelHistory: rest['levelHistory'] ?? {},
    rememberedLevels: rest['rememberedLevels'] ?? {},
  } as unknown as T;
}
