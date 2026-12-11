import classesJson from '../../../public/data/classes.json';
import skillsJson from '../../../public/data/skills.json';
import spellsJson from '../../../public/data/spells.json';
import {
  CharacterClass,
  ClassesData,
  ClassFeature,
  SkillsData,
  SpellsData,
  WeaponProficiency,
} from '.';

// Checks the structured fields in classes.json against the rulebook text stored next to
// them (proficiencies.skills / .magic), so the two can't drift apart.
const classes = (classesJson as ClassesData).classes;
const skills = (skillsJson as SkillsData).skills;
const schools = (spellsJson as SpellsData).schools.map((s) => s.name);

const skillIdByName = new Map(skills.map((s) => [s.name, s.id]));

/** "Athletics and Armorer, plus 2 of: A, B, C" → fixed names, N, option names. */
function parseSkillsText(text: string) {
  const match = /^(.*?)(?:, plus (\d+) of: (.*))?$/.exec(text)!;
  const names = (list: string) => list.split(/, | and /).map((s) => s.trim());
  return {
    fixed: names(match[1]),
    choose: match[2] ? Number(match[2]) : 0,
    options: match[3] ? names(match[3]) : [],
  };
}

/**
 * "All weapon skills: A, B" / "A, B, and thrown Marksman weapons" / "one-handed Blunt Weapons"
 * → sorted labels such as "Blunt Weapon (oneHanded)".
 */
function parseWeaponsText(text: string): string[] {
  const list = text.replace(/^All weapon skills: /, '').split(/, (?:and )?/);
  return list
    .map((item) => {
      const only = item.startsWith('thrown ')
        ? 'thrown'
        : item.startsWith('one-handed ')
          ? 'oneHanded'
          : null;
      const skill = item
        .replace(/^(thrown|one-handed) /, '')
        .replace(/ weapons$/, '')
        .replace(/Weapons$/, 'Weapon');
      return only ? `${skill} (${only})` : skill;
    })
    .sort();
}

function describeWeapons(list: WeaponProficiency[]): string[] {
  return list.map((p) => (p.only ? `${p.skill} (${p.only})` : p.skill)).sort();
}

describe('classes.json structured fields', () => {
  it('has all nine classes', () => {
    expect(classes.map((c) => c.id)).toEqual([
      'warrior',
      'mage',
      'thief',
      'barbarian',
      'sorcerer',
      'bard',
      'assassin',
      'monk',
      'archer',
    ]);
  });

  describe.each(classes.map((c) => [c.name, c] as const))('%s', (_, cls) => {
    it('has skill proficiencies, magic schools and saving throws', () => {
      expect(cls.skillProficiencies.fixed.length).toBeGreaterThan(0);
      expect(cls.skillProficiencies.choose).toBeGreaterThan(0);
      expect(Array.isArray(cls.magicSchools)).toBe(true);
      expect(cls.savingThrows).toHaveLength(2);
    });

    it('uses skill ids that exist in skills.json', () => {
      const ids = new Set(skills.map((s) => s.id));
      const { fixed, options } = cls.skillProficiencies;
      for (const id of [...fixed, ...options]) expect(ids).toContain(id);
    });

    it('never lists a fixed skill as an option, and has enough options to choose from', () => {
      const { fixed, options, choose } = cls.skillProficiencies;
      expect(options.filter((id) => fixed.includes(id))).toEqual([]);
      expect(new Set(options).size).toBe(options.length);
      expect(choose).toBeLessThanOrEqual(options.length);
    });

    it('matches the rulebook skills text', () => {
      const parsed = parseSkillsText(cls.proficiencies.skills);
      expect(cls.skillProficiencies.fixed).toEqual(parsed.fixed.map((n) => skillIdByName.get(n)));
      expect(cls.skillProficiencies.options).toEqual(
        parsed.options.map((n) => skillIdByName.get(n)),
      );
      expect(cls.skillProficiencies.choose).toBe(parsed.choose);
    });

    it('has magic schools exactly when it has a caster track, matching the magic text', () => {
      expect(cls.magicSchools.length > 0).toBe(cls.casterTrack !== null);
      for (const school of cls.magicSchools) {
        expect(schools).toContain(school);
        if (!cls.proficiencies.magic.startsWith('All six schools')) {
          expect(cls.proficiencies.magic).toContain(school);
        }
      }
      if (cls.proficiencies.magic.startsWith('All six schools')) {
        expect([...cls.magicSchools].sort()).toEqual([...schools].sort());
      }
    });

    it('has saving throws in both favored attributes', () => {
      expect(cls.savingThrows).toEqual(cls.favoredAttributes);
    });

    it('has the weapon proficiencies of the rulebook weapons text', () => {
      expect(describeWeapons(cls.weaponProficiencies)).toEqual(
        parseWeaponsText(cls.proficiencies.weapons),
      );
    });
  });

  it('gives Warrior and Archer a Fighting Style from their level 1 feature text', () => {
    for (const id of ['warrior', 'archer']) {
      const cls = classes.find((c) => c.id === id)!;
      const feature = cls.features.find((f) => f.level === 1 && f.name === 'Fighting Style')!;
      const choice = cls.levelOneChoice;
      expect(choice?.kind).toBe('fightingStyle');
      if (choice?.kind !== 'fightingStyle') continue;
      // The data capitalises each style's text, the book continues the sentence in lower case.
      for (const style of choice.options) {
        expect(feature.text.toLowerCase()).toContain(`${style.name}: ${style.text}`.toLowerCase());
      }
    }
  });

  it('gives AC bonuses only to Sword and Board (shield) and Skirmisher (light or no armor)', () => {
    const withBonus = classes.flatMap((c) =>
      c.levelOneChoice?.kind === 'fightingStyle'
        ? c.levelOneChoice.options.filter((s) => s.acBonus).map((s) => [s.name, s.acBonus])
        : [],
    );
    expect(withBonus).toEqual([
      ['Sword and Board', { value: 1, when: 'shield' }],
      ['Skirmisher', { value: 1, when: 'lightOrNoArmor' }],
      ['Sword and Board', { value: 1, when: 'shield' }],
    ]);
  });

  it('gives the Thief expertise in two skills, and no one else a level 1 choice', () => {
    const choices = Object.fromEntries(classes.map((c) => [c.id, c.levelOneChoice?.kind]));
    expect(choices).toEqual({
      warrior: 'fightingStyle',
      mage: undefined,
      thief: 'expertise',
      barbarian: undefined,
      sorcerer: undefined,
      bard: undefined,
      assassin: undefined,
      monk: undefined,
      archer: 'fightingStyle',
    });
    const thief = classes.find((c) => c.id === 'thief')!;
    expect(thief.levelOneChoice).toEqual({ kind: 'expertise', count: 2 });
  });

  it('gives unarmored defense to the Barbarian (Endurance, shield) and Monk (Agility, no shield)', () => {
    const withDefense = classes
      .filter((c) => c.unarmoredDefense)
      .map((c) => [c.id, c.unarmoredDefense]);
    expect(withDefense).toEqual([
      ['barbarian', { attribute: 'endurance', shieldAllowed: true }],
      ['monk', { attribute: 'agility', shieldAllowed: false }],
    ]);
  });
});

describe('classes.json armor proficiencies and subclass grants', () => {
  const skillNameById = new Map(skills.map((s) => [s.id, s.name]));
  const attributeName = (id: string) => id[0].toUpperCase() + id.slice(1);

  it.each(classes.map((c) => [c.name, c] as const))(
    '%s: armorProficiencies match the armor text',
    (_, cls) => {
      const text = cls.proficiencies.armor;
      expect(cls.armorProficiencies).toEqual({
        types: (['Light', 'Medium', 'Heavy'] as const).filter((t) => text.includes(t)),
        unarmored: text.includes('Unarmored'),
        block: text.includes('Block'),
      });
    },
  );

  /** Skill names and "X saving throws" in the "Proficiency in ..." / "Expertise in ..." clauses. */
  function grantsFromText(text: string) {
    const found = { proficiency: new Set<string>(), expertise: new Set<string>() };
    for (const clause of text.split(/;\s*/)) {
      const kind = /^proficiency in/i.test(clause)
        ? 'proficiency'
        : /^expertise in/i.test(clause)
          ? 'expertise'
          : null;
      if (!kind) continue;
      for (const s of skills) {
        if (new RegExp(`\\b${s.name}\\b`).test(clause)) found[kind].add(s.name);
      }
      for (const m of clause.matchAll(/(\w+) saving throws/g)) found[kind].add(`${m[1]} saves`);
    }
    return found;
  }

  const subclasses = classes.flatMap((c) => c.subclasses.map((s) => [s.name, s] as const));
  it.each(subclasses)('%s: proficiencyGrants match the grants text', (_, sub) => {
    const g = sub.proficiencyGrants;
    const proficiency = new Set([
      ...(g.armor ?? []).map((t) => `${t} Armor`),
      ...(g.unarmored ? ['Unarmored'] : []),
      ...(g.block ? ['Block'] : []),
      ...(g.weapons ?? []).map((w) => w.skill),
      ...(g.schools ?? []),
      ...(g.skills ?? []).map((id) => skillNameById.get(id)!),
      ...(g.saves ?? []).map((a) => `${attributeName(a)} saves`),
    ]);
    const expertise = new Set((g.expertise ?? []).map((id) => skillNameById.get(id)!));
    const text = grantsFromText(sub.grants);
    expect([...proficiency].sort()).toEqual([...text.proficiency].sort());
    expect([...expertise].sort()).toEqual([...text.expertise].sort());
  });

  it.each(subclasses)('%s: schoolTrack matches the grants text', (_, sub) => {
    const g = sub.proficiencyGrants;
    const track = sub.grants.match(/\((\w+) caster track\)/)?.[1];
    expect(g.schoolTrack).toBe(track);
    // A track exactly when schools are granted.
    expect(Boolean(g.schools?.length)).toBe(Boolean(track));
  });
});

describe('classes.json level choices', () => {
  const data = classesJson as ClassesData;
  const skillIds = new Set(skills.map((s) => s.id));
  const shoutIds = new Set(data.shouts.map((s) => s.id));
  /** Wording that asks the player to pick something. */
  const CHOICE_TEXT =
    /\bchoose\b|of your choice|your choice|\bpick\b|learn (one|two) (more )?\w* ?shouts?|expertise in (one|two)/i;

  type Owner = { name: string; features: ClassFeature[] };
  const owners: [string, CharacterClass, Owner][] = classes.flatMap((c) => [
    [c.name, c, c] as [string, CharacterClass, Owner],
    ...c.subclasses.map((s) => [`${c.name} › ${s.name}`, c, s] as [string, CharacterClass, Owner]),
  ]);
  const features = owners.flatMap(([label, cls, owner]) =>
    owner.features.map((f) => [`${label}: ${f.name}`, cls, f] as const),
  );

  it.each(features)(
    '%s: a feature that says "choose" has choice data or is a level 1 or in-play choice',
    (_, cls, f) => {
      if (!CHOICE_TEXT.test(f.text)) {
        expect(f.choices).toBeUndefined();
        return;
      }
      const levelOne = f.level === 1 && !!cls.levelOneChoice;
      expect(Boolean(f.choices?.length) || f.inPlayChoice === true || levelOne).toBe(true);
    },
  );

  it.each(features)('%s: choice ids are unique and options resolve', (_, cls, f) => {
    for (const choice of f.choices ?? []) {
      expect(choice.id).toMatch(/^[a-z0-9-]+$/);
      if (choice.kind === 'expertise' && Array.isArray(choice.options)) {
        for (const id of choice.options) expect(skillIds.has(id)).toBe(true);
      }
      if (choice.kind === 'schoolFocus') expect(cls.magicSchools.length).toBeGreaterThan(0);
    }
    if (f.grantsShout) expect(shoutIds.has(f.grantsShout)).toBe(true);
  });

  it('choice ids are unique across the whole file', () => {
    const ids = features.flatMap(([, , f]) => (f.choices ?? []).map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('counts match the text: "two" picks two, "one" picks one', () => {
    for (const [, , f] of features) {
      for (const choice of f.choices ?? []) {
        if (choice.kind !== 'expertise' && choice.kind !== 'school' && choice.kind !== 'shout')
          continue;
        const words =
          choice.kind === 'expertise'
            ? /expertise in (two|one|\w+)/i.exec(f.text)?.[1]
            : choice.kind === 'shout'
              ? /learn (two|one)/i.exec(f.text)?.[1]
              : /(two|one|second) (?:\w+ )?schools?|(one) other school|(second) extra school/i
                  .exec(f.text)
                  ?.slice(1)
                  .find(Boolean);
        const expected = words === 'two' ? 2 : 1;
        // Fence's Eye: "two more skills"; Cover Identity / Pathfinder: "one of them".
        const count =
          choice.kind === 'expertise' && /expertise in two (more )?skills/i.test(f.text)
            ? 2
            : expected;
        expect(choice.count, `${f.name}`).toBe(count);
      }
    }
  });

  it('the book: every choice feature from level 2 up', () => {
    const list = features
      .filter(([, , f]) => f.choices?.length)
      .map(([label, , f]) => `${label} (${f.level}): ${f.choices!.map((c) => c.kind).join('+')}`);
    expect(list).toEqual([
      'Mage: School Focus (5): schoolFocus',
      'Mage: School Focus (2) (13): schoolFocus',
      'Mage › Wizard: Arcane Devotion (3): school',
      'Mage › Wizard: Spell Mastery (17): spellMastery',
      "Thief: Fence's Eye (10): expertise",
      "Barbarian › Tongue: Thu'um (3): shout",
      'Barbarian › Tongue: War Cry (6): shout',
      'Barbarian › Tongue: Two Words (9): shout',
      'Barbarian › Tongue: Voice of the Warrior (11): shout',
      'Barbarian › Tongue: Three Words (14): shout',
      'Barbarian › Tongue: Call of Valor (17): shout',
      'Bard: Learned (10): expertise+school',
      'Bard: Learned (2) (15): school',
      'Assassin › Agent: Cover Identity (3): expertise',
      'Monk › Graybeard: Way of the Voice (3): shout',
      "Monk › Graybeard: Kynareth's Breath (6): shout",
      'Monk › Graybeard: Two Words (9): shout',
      'Monk › Graybeard: Calm of the Mountain (11): shout',
      'Monk › Graybeard: Three Words (14): shout',
      'Monk › Graybeard: Bend Will (17): shout',
      'Archer › Scout: Pathfinder (3): expertise',
    ]);
  });

  it('shouts: two at 3, then one at 6, 9, 11, 14 and 17, plus the granted one', () => {
    for (const [cls, sub, granted] of [
      ['barbarian', 'tongue', 'call-of-valor'],
      ['monk', 'graybeard', 'bend-will'],
    ]) {
      const s = classes.find((c) => c.id === cls)!.subclasses.find((x) => x.id === sub)!;
      const counts = s.features.flatMap((f) =>
        (f.choices ?? []).map((c) => [f.level, c.kind === 'shout' ? c.count : 0]),
      );
      expect(counts).toEqual([
        [3, 2],
        [6, 1],
        [9, 1],
        [11, 1],
        [14, 1],
        [17, 1],
      ]);
      expect(s.features.find((f) => f.level === 17)!.grantsShout).toBe(granted);
    }
  });

  it('Bard tales: levels, the grants of Loremaster and Pilgrim: Road-Hardened', () => {
    const bard = classes.find((c) => c.id === 'bard')!;
    expect(bard.tales!.every((t) => [3, 6, 9, 11, 14, 17].includes(t.level))).toBe(true);
    for (const t of bard.tales!) {
      if (CHOICE_TEXT.test(t.text)) expect(t.inPlayChoice).toBe(true);
    }
    expect(bard.tales!.find((t) => t.name === 'Loremaster')!.grants).toEqual({
      expertise: ['lore'],
    });
    expect(bard.tales!.find((t) => t.name === 'Pilgrim: Road-Hardened')!.grants).toEqual({
      schools: ['Restoration'],
      schoolTrack: 'Half',
      skills: ['survival'],
    });
  });

  it('Arcane Devotion adds 2 × level to base magicka', () => {
    const wizard = classes.find((c) => c.id === 'mage')!.subclasses.find((s) => s.id === 'wizard')!;
    expect(wizard.features.find((f) => f.name === 'Arcane Devotion')!.magickaPerLevel).toBe(2);
  });
});
