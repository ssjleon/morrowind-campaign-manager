/** The shouts have their own colour in the Classes book, next to the classes. */
export const SHOUT_COLOR = 'class-dragon-shouts';

/**
 * The CSS class that colours a name, heading or bar by character class: "class-mage". The
 * component's styles pick the property with the `class-color` mixin.
 */
export function classColor(classId: string | null | undefined): string {
  return classId ? `class-${classId}` : '';
}

/** The colour of a feature: the class's, unless it comes from the race or the birthsign. */
export function featureColor(
  feature: { origin: 'class' | 'subclass' | 'tale' | 'race' | 'birthsign' | 'item' },
  classId: string | undefined,
): string {
  return feature.origin === 'race' || feature.origin === 'birthsign' ? '' : classColor(classId);
}
