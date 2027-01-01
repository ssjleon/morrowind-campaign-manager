/**
 * Taking over a creature (Beast Tongue, the Command spells and items, Command the Dead), pure:
 * which requests a spell or an item makes, and the new play state with one Journal line once the
 * player has picked the creature. The lists are rules/controlled.ts.
 */
import { BestiaryEntry } from '../../../campaigns/bestiary';
import { LogLine, Spell } from '../../../models';
import { MAX_EFFECTS, roundsText, spellDuration, TOO_MANY_EFFECTS } from '../../../rules/carry';
import { CatalogEntry } from '../../../rules/catalog';
import {
  canControl,
  controlOfSpell,
  ControlRequest,
  CONTROLS,
  inSummonPlaces,
} from '../../../rules/controlled';
import { creatureEffects, mustReplace } from '../../../rules/creatures';
import { replacedText } from './spell-effects';
import { SheetState } from './derive';

/** The Command spells among these. `item`: what holds them, for its name in the question. */
export function controlsOfSpells(
  spells: readonly Spell[],
  dc: number | null,
  options: { item?: string; times?: number } = {},
): ControlRequest[] {
  return spells.flatMap((spell) => {
    const control = controlOfSpell(spell);
    if (!control) return [];
    return [
      {
        control,
        source: options.item ? `${options.item}: ${spell.name}` : spell.name,
        dc,
        duration: spellDuration(spell, options.times),
        maxLevel: null,
      },
    ];
  });
}

/** What using (or striking with) this item takes over. `dc`: after an overcharge. */
export function controlsOfItem(entry: CatalogEntry, dc: number | null): ControlRequest[] {
  const e = entry.enchantment;
  if (!e || (e.kind !== 'used' && e.kind !== 'strikes')) return [];
  const own: ControlRequest[] = e.control
    ? [
        {
          control: 'command-any',
          source: entry.name,
          dc,
          duration: roundsText(e.control.rounds),
          maxLevel: e.control.maxLevel,
        },
      ]
    : [];
  return [...own, ...controlsOfSpells(e.spells, dc, { item: entry.name })];
}

/** "Command Creature (DC 16): did it fail its save?" */
export function saveQuestion(request: Pick<ControlRequest, 'source' | 'dc'>): string {
  const dc = request.dc === null ? '' : ` (DC ${request.dc})`;
  return `${request.source}${dc}: did it fail its save?`;
}

export interface ControlPick {
  request: ControlRequest;
  entry: BestiaryEntry;
  /** Its Health now, 1 to the Bestiary's maximum. */
  health: number;
  /** The creatures in the summon places it replaces (effect ids). */
  replaces: readonly string[];
  /** Its magicka and fatigue, for the line when control ends; null while its block isn't loaded. */
  maximums?: { magicka: number | null; fatigue: number } | null;
}

/** The creature joins, right away; its numbers stay the Bestiary's. */
export function takeControl(
  state: SheetState,
  { request, entry, health, replaces, maximums }: ControlPick,
  summonLimit: number,
  id: string,
): { state: SheetState; log: LogLine } | { problem: string } {
  const { by } = CONTROLS[request.control];
  if (!canControl(entry, request)) {
    return { problem: `${request.source} doesn't work on ${entry.name}` };
  }
  if (!Number.isInteger(health) || health < 1 || health > entry.health) {
    return { problem: `Enter its current Health, from 1 to ${entry.health}` };
  }
  const gone = inSummonPlaces(state.effects).filter((e) => replaces.includes(e.id));
  if (by === 'command') {
    const places = inSummonPlaces(state.effects).length - gone.length;
    if (mustReplace(places, 1, summonLimit)) return { problem: 'There is no room for another one' };
  } else {
    // Beast Tongue and Command the Dead take no summon place, but there is one of each at most.
    const same = creatureEffects(state.effects).find((e) => e.by === by);
    if (same) return { problem: `End control of ${same.name} first` };
  }
  const effects = state.effects.filter((e) => !gone.some((g) => g.id === e.id));
  if (effects.length >= MAX_EFFECTS) return { problem: TOO_MANY_EFFECTS };
  const lasts = request.duration ? `, ${request.duration}` : '';
  return {
    state: {
      ...state,
      effects: [
        ...effects,
        {
          id,
          target: 'creature',
          kind: 'controlled',
          by,
          sourceKey: entry.key,
          name: entry.name,
          color: entry.color,
          source: request.source,
          lost: entry.health - health,
          max: entry.health,
          ...(maximums && { maxFatigue: maximums.fatigue }),
          ...(maximums?.magicka && { maxMagicka: maximums.magicka }),
          temp: 0,
          duration: request.duration,
        },
      ],
    },
    log: {
      kind: 'power',
      text:
        `Took control of ${entry.name} (${request.source}, ` +
        `${health} / ${entry.health} Health${lasts})${replacedText(gone)}`,
      detail: null,
      flag: null,
    },
  };
}
