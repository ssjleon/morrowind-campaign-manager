import { TabDef } from '../parts/tab-list';
import { FeatureView } from './derive';

export type ActionTabId =
  'powers' | 'shouts' | 'attacks' | 'creatures' | 'exertions' | 'fortify' | 'afflictions';

/**
 * The powers and toggles used most in a fight (bonus actions, reactions, anything with uses
 * or a cost): the Actions block's Powers tab.
 */
export function quickFeatures(features: readonly FeatureView[]): FeatureView[] {
  return features.filter(
    (f) =>
      (f.kind === 'power' || f.kind === 'toggle' || f.kind === 'reaction') &&
      (f.uses !== null ||
        !!f.cost.fatigue ||
        !!f.cost.magicka ||
        f.on ||
        // Monk techniques, Relentless Fury: used often in a fight.
        f.results.some((r) => r.type === 'techniques' || r.type === 'escalatingSave')) &&
      f.action !== 'shortRest',
  );
}

export interface ActionTabsInput {
  features: readonly FeatureView[];
  /** Shouts the character knows. */
  shoutCount: number;
  /** Summons and companions with the character. */
  creatureCount: number;
  /** Can keep companions (Green Pact Taming). */
  canTame: boolean;
  /** Fortify effects on the play state, and active bound spells. */
  effectCount: number;
  /** Conditions on the character (automatic ones included). */
  conditionCount: number;
  /** Weaknesses, resistances and immunities the player added. */
  defenseCount: number;
  /** Diseases caught and not cured. */
  diseaseCount: number;
  /** Constant items in use. */
  wornCount: number;
}

/**
 * The Actions block's tabs with their counts, so nothing active hides behind another tab.
 * Powers only shows when there is something to list, Shouts only once a shout is known (only
 * the Tongue and the Graybeard learn them), Creatures while there is a summon or a companion (a
 * Beastmaster always has it: that is where beasts are tamed).
 */
export function actionTabs(input: ActionTabsInput): TabDef<ActionTabId>[] {
  const quick = quickFeatures(input.features);
  const tabs: TabDef<ActionTabId>[] = [];
  if (quick.length) {
    tabs.push({
      id: 'powers',
      label: 'Powers',
      count: quick.filter((f) => f.uses && f.uses.left > 0).length,
      countLabel: 'with uses left',
    });
  }
  if (input.shoutCount) tabs.push({ id: 'shouts', label: 'Shouts' });
  tabs.push(
    { id: 'attacks', label: 'Attacks' },
    ...(input.creatureCount || input.canTame
      ? [
          {
            id: 'creatures' as const,
            label: 'Creatures',
            count: input.creatureCount,
            countLabel: 'with you',
          },
        ]
      : []),
    { id: 'exertions', label: 'Exertions' },
    {
      id: 'fortify',
      label: 'Fortify & toggles',
      count: input.effectCount + input.features.filter((f) => f.on).length,
      countLabel: 'on',
    },
    {
      id: 'afflictions',
      label: 'Effects & Afflictions',
      count: input.conditionCount + input.diseaseCount + input.defenseCount + input.wornCount,
      countLabel: 'active',
    },
  );
  return tabs;
}
