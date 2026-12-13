/**
 * Paths of the art in public/images/ (built by `npm run art` from design/images/). Pure.
 * Use them on a plain `<img>` with width and height, so nothing moves while it loads, and
 * `loading="lazy"` in lists. Portraits take `portraitAlt`; an icon right beside its written
 * name takes `alt=""`, or screen readers would say the name twice.
 */
import { AttributeId, Sex } from '../../models';

/** 'dark-elf' → 'Dark_Elf', how the files are named. */
function fileName(id: string): string {
  return id
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('_');
}

export function racePortrait(raceId: string, sex: Sex): string {
  return `/images/races/${fileName(raceId)}_${sex}.svg`;
}

/** "Dark Elf, female". */
export function portraitAlt(raceName: string, sex: Sex): string {
  return `${raceName}, ${sex}`;
}

export function attributeIcon(id: AttributeId): string {
  return `/images/attributes/${fileName(id)}.svg`;
}

export function resourceIcon(pool: 'health' | 'magicka' | 'fatigue'): string {
  return `/images/resources/${fileName(pool)}.svg`;
}

export function birthsignIcon(id: string): string {
  return `/images/birthsigns/${fileName(id)}.svg`;
}
