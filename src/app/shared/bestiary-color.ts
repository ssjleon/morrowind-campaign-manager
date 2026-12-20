import type { BestiaryColor } from '../campaigns/bestiary';

/**
 * The CSS class that colours a name, heading or bar in the Bestiary's stat-block colour:
 * "bestiary-daedra". Components pick the property with the `bestiary-color` mixin. Null
 * (a hidden enemy as players see it) gives no colour at all.
 */
export function bestiaryColorClass(color: BestiaryColor | null | undefined): string {
  return color ? `bestiary-${color}` : '';
}

/** The expansion label colours: Tribunal in gold, Bloodmoon in blue (the book's). */
export function expansionClass(expansion: 'Tribunal' | 'Bloodmoon' | null): string {
  return expansion ? `bestiary-${expansion.toLowerCase()}` : '';
}
