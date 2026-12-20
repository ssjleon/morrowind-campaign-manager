/// <reference types="node" />
// The Bestiary colours are read from the real tokens file, so a colour too dark to read, or
// one the mixin's map doesn't have, fails here.
import { readFileSync } from 'node:fs';
import creaturesJson from '../../../public/data/creatures.json';
import { BESTIARY_COLORS, bestiaryEntries } from '../campaigns/bestiary';
import { CreaturesData } from '../models';
import { bestiaryColorClass, expansionClass } from './bestiary-color';

const scss = readFileSync('src/styles/_tokens.scss', 'utf8');
const tokens = new Map(
  [...scss.matchAll(/^\$(color-[a-z-]+):\s*(#[0-9a-f]{6});/gim)].map((m) => [m[1], m[2]]),
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((name) => luminance(tokens.get(name)!)).sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The colours read from Morrowind_Bestiary.pdf's stat-block headings. */
const BOOK: Record<string, string> = {
  beasts: '#5b6b2e',
  goblins: '#6b4e2e',
  undead: '#4f5d43',
  daedra: '#8b1e1e',
  constructs: '#8a6a2f',
  'sixth-house': '#6e2c5a',
  common: '#5a6b73',
  divine: '#8a6a2f',
  tribunal: '#a0781c',
  bloodmoon: '#2f6e9e',
};

describe('Bestiary colours', () => {
  it("keeps the book's colours and a readable shade of each", () => {
    for (const [key, hex] of Object.entries(BOOK)) {
      expect(tokens.get(`color-bestiary-${key}`), key).toBe(hex);
      const text = `color-bestiary-${key}-text`;
      expect(contrast(text, 'color-panel'), key).toBeGreaterThanOrEqual(4.8);
      expect(contrast(text, 'color-panel-raised'), key).toBeGreaterThanOrEqual(4.5);
      expect(scss, key).toContain(`  ${key}: $${text},`);
    }
  });

  it('maps every colour key to a shade (people use their class token)', () => {
    for (const key of BESTIARY_COLORS) {
      const shade = key in BOOK ? `color-bestiary-${key}-text` : `color-class-${key}-text`;
      expect(scss, key).toContain(`  ${key}: $${shade},`);
    }
  });

  it('colours creatures by family and people as the book does', () => {
    const list = bestiaryEntries(creaturesJson as unknown as CreaturesData);
    const color = (key: string) => list.find((e) => e.key === key)!.color;
    expect(color('creature:cliff-racer')).toBe('beasts');
    expect(color('creature:ancestral-ghost')).toBe('undead');
    expect(color('creature:scamp')).toBe('daedra');
    expect(color('creature:centurion-spider')).toBe('constructs');
    expect(color('creature:ash-slave')).toBe('sixth-house');
    // The stat-block heading colours in the PDF, one per block.
    const named: Record<string, string> = {
      'caius-cosades': 'monk',
      'nibani-maesa': 'mage',
      'divayth-fyr': 'sorcerer',
      'yagrum-bagarn': 'common',
      vivec: 'divine',
      'dagoth-ur': 'divine',
      'bolvyn-venim': 'warrior',
      gothren: 'sorcerer',
      'orvas-dren': 'warrior',
      'sjoring-hard-heart': 'warrior',
      'trebonius-artorius': 'mage',
      'gentleman-jim-stacey': 'thief',
      'eno-hlaalu': 'assassin',
      'varus-vantinius': 'warrior',
      'tholer-saryoni': 'mage',
    };
    for (const [id, c] of Object.entries(named)) expect(color(`named:${id}`), id).toBe(c);
    const templates: Record<string, string> = {
      commoner: 'common',
      noble: 'bard',
      pilgrim: 'bard',
      dreamer: 'sixth-house',
      scholar: 'mage',
      guard: 'warrior',
      ordinator: 'warrior',
      'buoyant-armiger': 'warrior',
      mercenary: 'warrior',
      knight: 'warrior',
      crusader: 'warrior',
      barbarian: 'barbarian',
      archer: 'archer',
      witchhunter: 'archer',
      thief: 'thief',
      bandit: 'thief',
      assassin: 'assassin',
      agent: 'assassin',
      monk: 'monk',
      bard: 'bard',
      mage: 'mage',
      battlemage: 'mage',
      healer: 'mage',
      sorcerer: 'sorcerer',
      spellsword: 'sorcerer',
      necromancer: 'sorcerer',
      mabrigash: 'mage',
    };
    for (const [id, c] of Object.entries(templates)) {
      const ranks = list.filter((e) => e.key.startsWith(`npc:${id}:`));
      expect(ranks.length, id).toBeGreaterThan(0);
      for (const r of ranks) expect(r.color, r.key).toBe(c);
    }
  });

  it('gives the CSS classes, and none for a hidden enemy', () => {
    expect(bestiaryColorClass('daedra')).toBe('bestiary-daedra');
    expect(bestiaryColorClass(null)).toBe('');
    expect(expansionClass('Tribunal')).toBe('bestiary-tribunal');
    expect(expansionClass(null)).toBe('');
  });
});
