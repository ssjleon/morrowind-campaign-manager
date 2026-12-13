export interface Rulebook {
  name: string;
  /** File name in docs/rules/, served under /rulebooks/ (see the assets in angular.json). */
  file: string;
  /** The size shown in the menu; rulebooks-menu.spec.ts compares it with the real file. */
  size: string;
}

export const RULEBOOKS: Rulebook[] = [
  { name: 'Basic Rules', file: 'Morrowind_TTRPG_Basic_Rules.pdf', size: '1.8 MB' },
  { name: 'Classes', file: 'Morrowind_Classes.pdf', size: '0.5 MB' },
  { name: 'Spellbook', file: 'Morrowind_Spellbook.pdf', size: '0.4 MB' },
  { name: 'Armory', file: 'Morrowind_Armory.pdf', size: '1.3 MB' },
  { name: 'Bestiary', file: 'Morrowind_Bestiary.pdf', size: '1.6 MB' },
];
