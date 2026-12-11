import classesJson from '../../../public/data/classes.json';
import racesJson from '../../../public/data/races.json';
import { ClassesData, RacesData } from '../models';
import { proficiencies, proficiencySources, ProficiencyInput, skillId } from './proficiencies';
import { raceModifiers } from './race-modifiers';

const classes = (classesJson as unknown as ClassesData).classes;
const races = (racesJson as RacesData).races;
const cls = (id: string) => classes.find((c) => c.id === id)!;
const sub = (classId: string, id: string) => cls(classId).subclasses.find((s) => s.id === id)!;

function input(overrides: Partial<ProficiencyInput> & { cls: ProficiencyInput['cls'] }) {
  return {
    subclass: null,
    level: 1,
    chosenSkills: [],
    expertiseSkills: [],
    modifiers: [],
    ...overrides,
  };
}

describe('proficiencies', () => {
  it('turns skill names into skills.json ids', () => {
    expect(skillId('Blunt Weapon')).toBe('blunt-weapon');
    expect(skillId('Hand-to-hand')).toBe('hand-to-hand');
  });

  it('gives the Warrior every armor type, Block, and its weapon and armor skills', () => {
    const p = proficiencies(input({ cls: cls('warrior'), chosenSkills: ['lore'] }));
    expect(p.armor).toEqual(['Light', 'Medium', 'Heavy']);
    expect(p.block).toBe(true);
    for (const id of ['long-blade', 'axe', 'heavy-armor', 'block', 'athletics', 'lore']) {
      expect(p.skills.has(id)).toBe(true);
    }
    expect(p.skills.has('unarmored')).toBe(false);
    expect(p.saves).toEqual(['strength', 'endurance']);
  });

  it('gives the Mage no armor, the Unarmored skill and its six schools', () => {
    const p = proficiencies(input({ cls: cls('mage') }));
    expect(p.armor).toEqual([]);
    expect(p.block).toBe(false);
    expect(p.skills.has('unarmored')).toBe(true);
    expect(p.skills.has('destruction')).toBe(true);
    expect(p.schools.length).toBe(6);
  });

  it('adds a subclass from level 3: Battlemage gets Heavy armor, Axe and Blunt Weapon', () => {
    const at = (level: number) =>
      proficiencies(input({ cls: cls('mage'), subclass: sub('mage', 'battlemage'), level }));
    expect(at(2).armor).toEqual([]);
    expect(at(3).armor).toEqual(['Heavy']);
    expect(at(3).weapons.map((w) => w.skill)).toEqual(['Short Blade', 'Axe', 'Blunt Weapon']);
    expect(at(3).expertise.has('destruction')).toBe(true);
  });

  it("adds a subclass's saving throws and schools (Crusader: Willpower, Restoration)", () => {
    const p = proficiencies(
      input({ cls: cls('warrior'), subclass: sub('warrior', 'crusader'), level: 3 }),
    );
    expect(p.saves).toEqual(['strength', 'endurance', 'willpower']);
    expect(p.schools).toEqual(['Restoration']);
  });

  it('gives Block to a race with a Block bonus (Orc Thief), but not its armor types', () => {
    const orc = races.find((r) => r.id === 'orc')!;
    const p = proficiencies(input({ cls: cls('thief'), modifiers: raceModifiers(orc, 'male') }));
    expect(p.block).toBe(true);
    expect(p.armor).toEqual(['Light']);
    expect(proficiencies(input({ cls: cls('thief') })).block).toBe(false);
  });
});

describe('proficiencySources', () => {
  it('names the class, subclass and race behind each proficiency', () => {
    const orc = races.find((r) => r.id === 'orc')!;
    const p = proficiencySources(
      input({
        cls: cls('warrior'),
        subclass: sub('warrior', 'crusader'),
        level: 3,
        chosenSkills: ['lore'],
        modifiers: raceModifiers(orc, 'male'),
        raceName: 'Orc',
      }),
    );
    expect(p.armor.find((a) => a.value === 'Heavy')?.sources).toEqual(['Warrior (class)']);
    expect(p.block?.sources).toEqual(['Warrior (class)', 'Orc (race)']);
    expect(p.schools.find((s) => s.value === 'Restoration')?.sources).toEqual([
      'Crusader (subclass)',
    ]);
    expect(p.saves.find((s) => s.value === 'willpower')?.sources).toEqual(['Crusader (subclass)']);
    expect(p.skills.find((s) => s.value === 'lore')?.sources).toEqual(['Warrior (class, chosen)']);
  });

  it('marks Thief Expertise as coming from the class', () => {
    const p = proficiencySources(
      input({ cls: cls('thief'), expertiseSkills: ['sneak', 'security'] }),
    );
    expect(p.expertise.map((e) => e.sources[0])).toEqual([
      'Thief (Expertise)',
      'Thief (Expertise)',
    ]);
  });

  it('agrees with proficiencies() for every class and subclass', () => {
    for (const c of classes) {
      for (const s of [null, ...c.subclasses]) {
        const i = input({ cls: c, subclass: s, level: 5 });
        const sources = proficiencySources(i);
        const plain = proficiencies(i);
        expect(sources.armor.map((a) => a.value)).toEqual(plain.armor);
        expect(sources.block !== null).toBe(plain.block);
        expect(new Set(sources.skills.map((e) => e.value))).toEqual(plain.skills);
        expect(sources.saves.map((e) => e.value)).toEqual(plain.saves);
        for (const e of [...sources.skills, ...sources.armor, ...sources.saves]) {
          expect(e.sources.length).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('proficiencies from the level history', () => {
  const bard = cls('bard');
  const tale = (name: string) => bard.tales!.find((t) => t.name === name)!;

  it("tale grants: Loremaster's Lore expertise, Road-Hardened's Restoration and Survival", () => {
    const p = proficiencySources(
      input({ cls: bard, level: 6, tales: [tale('Loremaster'), tale('Pilgrim: Road-Hardened')] }),
    );
    expect(p.expertise.find((e) => e.value === 'lore')!.sources).toEqual(['Loremaster (tale)']);
    expect(p.schools.find((s) => s.value === 'Restoration')!.sources).toEqual([
      'Pilgrim: Road-Hardened (tale)',
    ]);
    expect(p.skills.some((s) => s.value === 'survival')).toBe(true);
  });

  it("feature expertise (Fence's Eye) is listed with its source", () => {
    const p = proficiencySources(
      input({
        cls: cls('thief'),
        level: 10,
        featureExpertise: [{ value: 'security', source: "Fence's Eye (Thief)" }],
      }),
    );
    expect(p.expertise).toEqual([{ value: 'security', sources: ["Fence's Eye (Thief)"] }]);
  });

  it('the specialty grants count only from level 3', () => {
    const battlemage = sub('mage', 'battlemage');
    expect(
      proficiencies(input({ cls: cls('mage'), subclass: battlemage, level: 2 })).armor,
    ).toEqual([]);
    expect(
      proficiencies(input({ cls: cls('mage'), subclass: battlemage, level: 3 })).armor,
    ).toEqual(['Heavy']);
  });
});
