import creaturesJson from '../../../public/data/creatures.json';
import classesJson from '../../../public/data/classes.json';
import itemsJson from '../../../public/data/items.json';
import racesJson from '../../../public/data/races.json';
import skillsJson from '../../../public/data/skills.json';
import spellsJson from '../../../public/data/spells.json';
import { bestiaryEntries, BestiaryEntry } from '../campaigns/bestiary';
import { creatureBlock } from '../campaigns/creatures';
import { bestiaryBook, NpcRaceData } from '../campaigns/npc-race';
import { ControlId, CreatureEffect, CreaturesData, PlayEffect, Spell } from '../models';
import { spellDuration } from './carry';
import {
  canControl,
  controlEndedText,
  controlOfSpell,
  controlsUndead,
  inSummonPlaces,
} from './controlled';
import { creatureOwner, creaturesAfterRest, summonsOf } from './creatures';

const data = creaturesJson as unknown as CreaturesData;
const entries = bestiaryEntries(data);
const spells = (spellsJson as unknown as { spells: Spell[] }).spells;
const list = (control: ControlId, maxLevel: number | null = null) =>
  entries.filter((e) => canControl(e, { control, maxLevel }));
const names = (l: BestiaryEntry[]) => l.map((e) => e.name);

const effect = (o: Partial<CreatureEffect> = {}): CreatureEffect => ({
  id: 'w',
  target: 'creature',
  kind: 'controlled',
  by: 'command',
  sourceKey: 'creature:wolf',
  name: 'Wolf',
  color: 'beasts',
  source: 'Command Creature',
  lost: 4,
  max: 27,
  temp: 0,
  duration: '6 rounds',
  ...o,
});

describe('who can be taken over', () => {
  it('Beast Tongue: the 30 creatures whose type starts with beast, at any level', () => {
    expect(list('beast-tongue')).toHaveLength(30);
    expect(names(list('beast-tongue'))).toContain('Wolf');
    // In the Beasts chapter, but not of the beast type; and "daedra (beast)", "undead (beast)".
    for (const no of ['Riekling', 'Riekling Raider', 'Spriggan', 'Clannfear', 'Bonewolf']) {
      expect(names(list('beast-tongue')), no).not.toContain(no);
    }
  });

  it('Command the Dead: the 16 undead', () => {
    expect(list('command-the-dead')).toHaveLength(16);
    expect(list('command-the-dead').every((e) => e.color === 'undead')).toBe(true);
  });

  it('Command Creature: every creature but the 13 humanoids, both Dremora included', () => {
    const l = list('command-creature');
    expect(l).toHaveLength(data.creatures.length - 13);
    expect(names(l)).toEqual(expect.arrayContaining(['Dremora', 'Dremora Lord']));
    expect(l.every((e) => e.kind === 'creature')).toBe(true);
    expect(names(l)).not.toContain('Goblin');
  });

  it('Command Humanoid: the 13, every NPC rank and the named, never the two gods', () => {
    const l = list('command-humanoid');
    const ranks = data.npcTemplates.reduce((n, t) => n + t.ranks.length, 0);
    expect(l).toHaveLength(13 + ranks + data.namedNpcs.length - 2);
    expect(names(l)).toContain('Divayth Fyr');
    for (const god of ['Vivec', 'Dagoth Ur']) expect(names(l)).not.toContain(god);
  });

  it('the two items: both lists together, up to their level', () => {
    const both = new Set([...list('command-creature'), ...list('command-humanoid')]);
    expect(list('command-any')).toHaveLength(both.size);
    for (const max of [10, 15]) {
      const l = list('command-any', max);
      expect(l).toHaveLength([...both].filter((e) => e.level <= max).length);
      expect(Math.max(...l.map((e) => e.level))).toBe(max);
    }
  });

  it('a race changes nothing about it, and every name fits the initiative order', () => {
    const book = bestiaryBook(data, {
      races: racesJson,
      classes: classesJson,
      skills: skillsJson,
    } as unknown as NpcRaceData);
    let longest = '';
    for (const e of entries) {
      const raced = book.races.flatMap((r) =>
        e.kind === 'npc' ? [book.entry(`${e.key}:${r.id}:female`)!] : [],
      );
      for (const x of [e, ...raced]) {
        if (x.name.length > longest.length) longest = x.name;
        expect(canControl(x, { control: 'command-humanoid', maxLevel: null }), x.name).toBe(
          canControl(e, { control: 'command-humanoid', maxLevel: null }),
        );
      }
    }
    // firestore.rules, isPlayerCreature: at most 56.
    expect(longest.length).toBe(43);
  });
});

describe('the texts and the data agree', () => {
  it('only the two Command spells take over, for 6 rounds', () => {
    const command = spells.filter((s) => controlOfSpell(s));
    expect(command.map((s) => s.id)).toEqual(['command-creature', 'command-humanoid']);
    expect(spells.filter((s) => s.group === 'Command')).toEqual(command);
    for (const s of command) {
      expect(s.save).toBe('willpower');
      expect(spellDuration(s)).toBe('6 rounds');
    }
  });

  it('every item that makes a creature obey has its level and rounds', () => {
    type Row = { name: string; enchantment?: { text?: string; control?: object } };
    const all = Object.values(itemsJson).flatMap((v) => (Array.isArray(v) ? v : [])) as Row[];
    const obeys = all.filter((i) => /obeys your/.test(i.enchantment?.text ?? ''));
    expect(obeys.map((i) => i.name)).toEqual(['Amulet of Domination', "Aryon's Dominator (left)"]);
    expect(all.filter((i) => i.enchantment?.control)).toEqual(obeys);
    for (const i of obeys) {
      const m = /level (\d+) or lower.*for (\d+) rounds/.exec(i.enchantment!.text!)!;
      expect(i.enchantment!.control).toEqual({ maxLevel: Number(m[1]), rounds: Number(m[2]) });
    }
  });
});

describe('a controlled creature', () => {
  it('has the plain Bestiary numbers, whatever the owner has', () => {
    const owner = creatureOwner('Manami', 20, 6, []);
    owner.summonTemp = 40;
    owner.bonuses = (['summon', 'companion'] as const).map((of) => ({
      source: 'Test',
      of,
      undeadOnly: false,
      hit: 5,
      damage: 5,
      saves: 5,
      health: 20,
      apex: true,
    }));
    const book = bestiaryBook(data, {
      races: racesJson,
      classes: classesJson,
      skills: skillsJson,
    } as unknown as NpcRaceData);
    for (const key of ['creature:wolf', 'creature:bonewalker', 'npc:guard:1:orc:female']) {
      const plain = book.block(key)!;
      const c = effect({ name: plain.name, color: 'undead', max: plain.health });
      expect(creatureBlock(plain, c, owner)).toEqual({
        ...plain,
        name: `${plain.name} (Manami)`,
      });
    }
  });

  it('takes a summon place only when a Command spell or item took it', () => {
    const effects: PlayEffect[] = [
      effect({ id: 's', kind: 'summon', by: undefined }),
      effect({ id: 'c' }),
      effect({ id: 'b', by: 'beast-tongue' }),
      effect({ id: 'd', by: 'command-the-dead' }),
      effect({ id: 'p', kind: 'companion', by: undefined }),
    ];
    expect(inSummonPlaces(effects).map((e) => e.id)).toEqual(['s', 'c']);
    // Features about summoned creatures only (Master Conjurer).
    expect(summonsOf(effects).map((e) => e.id)).toEqual(['s']);
  });

  it('Bone Armor: undead summoned, commanded or taken with Command the Dead', () => {
    const undead = (o: Partial<CreatureEffect>) =>
      controlsUndead([effect({ color: 'undead', ...o })]);
    expect(undead({ kind: 'summon', by: undefined })).toBe(true);
    expect(undead({ by: 'command' })).toBe(true);
    expect(undead({ by: 'command-the-dead' })).toBe(true);
    expect(undead({ by: 'beast-tongue' })).toBe(false);
    expect(undead({ kind: 'companion', by: undefined })).toBe(false);
    expect(controlsUndead([effect()])).toBe(false);
    expect(controlsUndead([])).toBe(false);
  });

  it('ends on both rests, with its Health; summons and companions as before', () => {
    const effects: PlayEffect[] = [
      effect(),
      effect({ id: 's', kind: 'summon', name: 'Scamp', by: undefined, max: undefined }),
    ];
    expect(controlEndedText(effect())).toBe('Control of Wolf ended (23 / 27 Health)');
    const tired = { magickaSpent: 7, maxMagicka: 20, fatigueSpent: 5, maxFatigue: 11 };
    expect(controlEndedText(effect(tired))).toBe(
      'Control of Wolf ended (23 / 27 Health, 13 / 20 magicka, 6 / 11 fatigue)',
    );
    // Only what was spent, and only with the copied maximum (older ones have none).
    expect(controlEndedText(effect({ ...tired, magickaSpent: 0 }))).toBe(
      'Control of Wolf ended (23 / 27 Health, 6 / 11 fatigue)',
    );
    expect(controlEndedText(effect({ magickaSpent: 7, fatigueSpent: 5 }))).toBe(
      'Control of Wolf ended (23 / 27 Health)',
    );
    expect(creaturesAfterRest([effect(tired)], { healed: 0 }).released).toEqual([
      'Control of Wolf ended (23 / 27 Health, 13 / 20 magicka, 6 / 11 fatigue)',
    ]);
    const short = creaturesAfterRest(effects, { healed: 0 });
    expect(short.released).toEqual(['Control of Wolf ended (23 / 27 Health)']);
    expect(short.effects).toMatchObject([{ id: 's' }]);
    const long = creaturesAfterRest(effects, { long: true });
    expect(long).toMatchObject({ effects: [], ended: ['Scamp'], released: short.released });
  });
});
