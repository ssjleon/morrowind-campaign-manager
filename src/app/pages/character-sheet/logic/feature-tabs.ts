import { TabDef } from '../parts/tab-list';
import { FeatureView } from './derive';

export type FeatureTabId = 'powers' | 'toggles' | 'reactions' | 'traits' | 'shouts';

/** The Features sub-tab a feature is listed in: by its kind, passive and in-play ones together. */
export function featureTabOf(feature: Pick<FeatureView, 'kind'>): FeatureTabId {
  switch (feature.kind) {
    case 'power':
      return 'powers';
    case 'toggle':
      return 'toggles';
    case 'reaction':
      return 'reactions';
    default:
      return 'traits';
  }
}

/** The Features sub-tabs; one with nothing in it is left out. */
export function featureTabs(
  features: readonly Pick<FeatureView, 'kind'>[],
  shoutCount: number,
): TabDef<FeatureTabId>[] {
  const filled = new Set(features.map(featureTabOf));
  if (shoutCount) filled.add('shouts');
  const all: TabDef<FeatureTabId>[] = [
    { id: 'powers', label: 'Powers' },
    { id: 'toggles', label: 'Toggles' },
    { id: 'reactions', label: 'Reactions' },
    { id: 'traits', label: 'Features & traits' },
    { id: 'shouts', label: 'Shouts' },
  ];
  return all.filter((t) => filled.has(t.id));
}
