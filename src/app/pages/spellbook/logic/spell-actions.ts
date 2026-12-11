/**
 * Learning a spell on the Spellbook page: Buy (its price comes off the gold) or Add (free:
 * a gift, a quest, a scroll learned). Both are checked with canLearn(). Pure: returns the
 * new known spells, the new gold and the log line, written as one batch by the page.
 *
 * There is no shop and no DM switch: when spells may be bought or added is the table's
 * rule, and the DM sees every purchase in the journal.
 */
import type { PlayStateToSave } from '../../../services/character-backend';
import {
  Character,
  ClassesData,
  journalWrite,
  KnownSpell,
  NewLogEntry,
  Spell,
  WithId,
} from '../../../models';
import { levelState } from '../../../rules/levels';
import { canLearn, SpellLearner } from '../../../rules/spell-learning';

export type LearnHow = 'buy' | 'add';

export interface LearnedSpell {
  knownSpells: KnownSpell[];
  gold: number;
  log: Pick<NewLogEntry, 'kind' | 'text' | 'detail' | 'flag'>;
}

export type LearnResult = { learned: LearnedSpell } | { problem: string };

/** Who is learning: the class, level... (canLearn's input without the known spells). */
export type Learner = Omit<SpellLearner, 'knownSpellIds'>;

/** What learning changes: the known spells and the gold. */
export interface LearnState {
  knownSpells: readonly KnownSpell[];
  gold: number;
}

/** Why the button is disabled, or null: canLearn first, then the gold (Buy only). */
export function learnProblem(
  spell: Spell,
  learner: Learner,
  state: LearnState,
  how: LearnHow,
): string | null {
  const check = canLearn(spell, {
    ...learner,
    knownSpellIds: state.knownSpells.map((k) => k.spellId),
  });
  if (!check.ok) return check.reason;
  if (how === 'buy' && spell.price > state.gold) {
    return `Not enough gold: costs ${spell.price}, you have ${state.gold}`;
  }
  return null;
}

export function learnSpell(
  spell: Spell,
  learner: Learner,
  state: LearnState,
  how: LearnHow,
  characterName: string,
): LearnResult {
  const problem = learnProblem(spell, learner, state, how);
  if (problem) return { problem };
  // pricePaid only on bought spells (Firestore has no undefined).
  const known: KnownSpell =
    how === 'buy'
      ? { spellId: spell.id, source: 'bought', pricePaid: spell.price }
      : { spellId: spell.id, source: 'added' };
  const paid = how === 'buy' ? `bought, ${spell.price} gold` : 'added, free';
  return {
    learned: {
      knownSpells: [...state.knownSpells, known],
      gold: how === 'buy' ? state.gold - spell.price : state.gold,
      log: {
        kind: 'spell',
        text: `${characterName} learned ${spell.name} (${paid})`,
        detail: `${spell.school}, ${spell.level}`,
        flag: null,
      },
    },
  };
}

/** The character as a learner (subclass, tales and Learned schools from its level history). */
export function learnerOf(
  character: Character,
  classes: Pick<ClassesData, 'classes' | 'casterTracks'>,
): Learner | null {
  const cls = classes.classes.find((c) => c.id === character.classId);
  if (!cls) return null;
  const levels = levelState(cls, character.levelHistory, character.level);
  return {
    cls,
    subclass: levels.subclass,
    level: character.level,
    casterTracks: classes.casterTracks,
    learnedSchools: levels.learnedSchools,
    tales: levels.tales,
  };
}

/**
 * The batch for a learned spell (CharacterBackend.learnSpell): the character's play state
 * with the new known spells and gold, and the journal entry.
 */
export function learnWrite(
  character: WithId<Character>,
  learned: LearnedSpell,
  uid: string,
): { playState: PlayStateToSave; log: { path: [string, ...string[]]; entry: NewLogEntry } } {
  return {
    playState: {
      resources: character.resources,
      gold: learned.gold,
      knownSpells: learned.knownSpells,
      attributeDamage: character.attributeDamage,
      effects: character.effects,
      conditions: character.conditions,
      powerUses: character.powerUses,
      notes: character.notes,
      learnedIngredientEffects: character.learnedIngredientEffects,
      weaponPoisons: character.weaponPoisons,
      activeFeatures: character.activeFeatures,
      tempHealth: character.tempHealth,
    },
    log: journalWrite(character, learned.log, uid),
  };
}
