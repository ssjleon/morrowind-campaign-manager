/// <reference types="node" />
// Node's file functions: the specs check the real art files.
import { existsSync, readFileSync } from 'node:fs';
import birthsigns from '../../../../public/data/birthsigns.json';
import races from '../../../../public/data/races.json';
import skills from '../../../../public/data/skills.json';
import { AttributeId, Sex } from '../../models';
import { attributeIcon, birthsignIcon, portraitAlt, racePortrait, resourceIcon } from './art';

const SEXES: Sex[] = ['male', 'female'];

describe('art paths', () => {
  it('names the files as in public/images/', () => {
    expect(racePortrait('dark-elf', 'female')).toBe('/images/races/Dark_Elf_female.svg');
    expect(birthsignIcon('the-warrior')).toBe('/images/birthsigns/The_Warrior.svg');
    expect(portraitAlt('Dark Elf', 'female')).toBe('Dark Elf, female');
  });

  it('has a file, and its original, for everything in the rules data', () => {
    const paths = [
      ...races.races.flatMap((r) => SEXES.map((sex) => racePortrait(r.id, sex))),
      ...birthsigns.birthsigns.map((b) => birthsignIcon(b.id)),
      ...skills.attributes.map((a) => attributeIcon(a.id as AttributeId)),
      ...(['health', 'magicka', 'fatigue'] as const).map(resourceIcon),
    ];
    expect(paths).toHaveLength(44);
    const missing = paths.filter((p) => !existsSync(`public${p}`) || !existsSync(`design${p}`));
    expect(missing).toEqual([]);
  });

  it('changes only colours, and keeps the Dark Elves’ eyes red', () => {
    const shapes = (svg: string) => svg.replace(/#[0-9a-f]{6}\b/gi, '#');
    for (const sex of SEXES) {
      const path = racePortrait('dark-elf', sex);
      const built = readFileSync(`public${path}`, 'utf8');
      const original = readFileSync(`design${path}`, 'utf8');
      expect(shapes(built)).toBe(shapes(original));
      expect(built).toContain('#E01010');
      expect(built).not.toMatch(/#7030a0/i);
    }
  });
});
