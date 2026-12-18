import { defenseName } from './actions';
import { SheetState, SheetView } from './derive';

/** One badge of the affliction strip (sheet) and the party cards (campaign page). */
export interface AfflictionBadge {
  key: string;
  name: string;
  duration: string | null;
  /** The hover text: where it comes from and the rules text. */
  title: string;
  tone: 'good' | 'bad';
}

/** "Bandit's arrow · 1 hour": the source and duration a player typed, either may be missing. */
export function afflictionLabel(source: string | null, duration: string | null): string {
  return [source, duration].filter(Boolean).join(' · ');
}

/**
 * The active conditions (automatic ones too: Collapsed, Unconscious...), then the added
 * weaknesses, resistances and immunities.
 */
export function afflictionBadges(
  view: Pick<SheetView, 'conditions'>,
  state: Pick<SheetState, 'addedDefenses'>,
): AfflictionBadge[] {
  return [
    ...view.conditions.map((c) => ({
      key: `condition:${c.id}`,
      name: c.name,
      duration: c.duration,
      title: [afflictionLabel(c.from, null), c.text].filter(Boolean).join(': '),
      tone: c.id === 'invisible' ? ('good' as const) : ('bad' as const),
    })),
    ...state.addedDefenses.map((d) => ({
      key: d.id,
      name: defenseName(d),
      duration: d.duration,
      title: afflictionLabel(d.source, d.duration),
      tone: d.defense === 'weakness' ? ('bad' as const) : ('good' as const),
    })),
  ];
}
