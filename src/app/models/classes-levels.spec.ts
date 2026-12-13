import classesJson from '../../../public/data/classes.json';
import { ClassesData } from '.';
import { levelState } from '../rules/levels';

// Every level of the Classes book, transcribed from docs/rules/Morrowind_Classes.pdf (not
// from classes.json), so a feature that is missing, renamed or at the wrong level fails here.
// `table` is the Features column of the class's level table, levels 1 to 20; the lists are the
// "Name (level N)." headings under it. If the book changes, change this file with it.

type BookFeature = readonly [level: number, name: string];
interface BookClass {
  table: readonly string[];
  features: readonly BookFeature[];
  specialties: Readonly<Record<string, readonly BookFeature[]>>;
}

const BOOK: Readonly<Record<string, BookClass>> = {
  Warrior: {
    table: [
      'Fighting Style, Second Wind',
      'Battle Surge',
      'Choose specialty',
      'Attribute Score Improvement',
      'Extra Attack',
      'Specialty feature',
      'Conditioned',
      'Attribute Score Improvement',
      'Specialty feature',
      'Armor Training',
      'Specialty feature',
      'Attribute Score Improvement',
      'Indomitable',
      'Specialty feature',
      'Extra Attack (2)',
      'Attribute Score Improvement',
      'Specialty feature',
      'Guild Champion',
      'Specialty feature',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Fighting Style'],
      [1, 'Second Wind'],
      [2, 'Battle Surge'],
      [5, 'Extra Attack'],
      [7, 'Conditioned'],
      [10, 'Armor Training'],
      [13, 'Indomitable'],
      [15, 'Extra Attack (2)'],
      [18, 'Guild Champion'],
    ],
    specialties: {
      Knight: [
        [3, 'Knightly Training'],
        [6, 'Potent Draughts'],
        [9, 'Rallying Banner'],
        [11, 'Charged Steel'],
        [14, 'Steady Hands'],
        [17, 'Bulwark of the Order'],
        [19, 'Paragon'],
      ],
      Crusader: [
        [3, 'Faith Made Steel'],
        [6, 'Holy Strike'],
        [9, 'Battle Prayer'],
        [11, 'Aura of Faith'],
        [14, 'Cleansing Touch'],
        [17, 'Greater Aura'],
        [19, 'Champion of the Faith'],
      ],
      Blademaster: [
        [3, 'Blade Discipline'],
        [6, 'Parry and Riposte'],
        [9, 'Feint'],
        [11, 'Disarming Strike'],
        [14, 'Flowing Steel'],
        [17, "Master's Precision"],
        [19, 'Sword-Singer'],
      ],
    },
  },
  Mage: {
    table: [
      'Spellcasting, Efficient Casting',
      'Meditation',
      'Choose specialty',
      'Attribute Score Improvement',
      'School Focus',
      'Specialty feature',
      'Efficient Casting (2)',
      'Attribute Score Improvement',
      'Specialty feature',
      'Spell Weaving',
      'Specialty feature',
      'Attribute Score Improvement',
      'School Focus (2)',
      'Specialty feature',
      'Arcane Resilience',
      'Attribute Score Improvement',
      'Specialty feature',
      'Archmage',
      'Specialty feature',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Spellcasting'],
      [1, 'Efficient Casting'],
      [2, 'Meditation'],
      [5, 'School Focus'],
      [7, 'Efficient Casting (2)'],
      [10, 'Spell Weaving'],
      [13, 'School Focus (2)'],
      [15, 'Arcane Resilience'],
      [18, 'Archmage'],
    ],
    specialties: {
      Battlemage: [
        [3, 'War Wizard'],
        [6, 'Extra Attack'],
        [9, 'Armored Caster'],
        [11, 'Elemental Edge'],
        [14, 'Bound Commander'],
        [17, 'Destructive Surge'],
        [19, 'Battle Conjurer'],
      ],
      Healer: [
        [3, "Healer's Oath"],
        [6, 'Curing Touch'],
        [9, 'Mender'],
        [11, "Temple's Mercy"],
        [14, 'Blessed Healer'],
        [17, 'Swift Mending'],
        [19, "Saint's Hands"],
      ],
      Wizard: [
        [3, 'Arcane Devotion'],
        [6, 'Overcharge'],
        [9, 'Spell Critical'],
        [11, 'Sculpt Spells'],
        [14, 'Arcane Barrier'],
        [17, 'Spell Mastery'],
        [19, 'Grand Working'],
      ],
    },
  },
  Thief: {
    table: [
      'Expertise, Light Fingers',
      'Opportunist',
      'Choose specialty',
      'Attribute Score Improvement',
      'Uncanny Dodge',
      'Specialty feature',
      'Evasion',
      'Attribute Score Improvement',
      'Specialty feature',
      "Fence's Eye",
      'Specialty feature',
      'Attribute Score Improvement',
      'Slippery Mind',
      'Specialty feature',
      'Shadow Step',
      'Attribute Score Improvement',
      'Specialty feature',
      'Master Thief',
      'Specialty feature',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Expertise'],
      [1, 'Light Fingers'],
      [2, 'Opportunist'],
      [5, 'Uncanny Dodge'],
      [7, 'Evasion'],
      [10, "Fence's Eye"],
      [13, 'Slippery Mind'],
      [15, 'Shadow Step'],
      [18, 'Master Thief'],
    ],
    specialties: {
      Acrobat: [
        [3, 'Second-Story Training'],
        [6, 'Featherfall'],
        [9, 'Weightless'],
        [11, 'Tumble'],
        [14, 'Wall Runner'],
        [17, 'Ride the Wind'],
        [19, 'Untouchable'],
      ],
      Rogue: [
        [3, 'Street Fighter'],
        [6, 'Extra Attack'],
        [9, 'Dirty Fighting'],
        [11, 'Parry'],
        [14, "Brawler's Luck"],
        [17, 'Riposte'],
        [19, 'Swashbuckler'],
      ],
    },
  },
  Barbarian: {
    table: [
      'Battle Fury, Hide of the Wild',
      'Reckless Attack',
      'Choose specialty',
      'Attribute Score Improvement',
      'Extra Attack',
      'Specialty feature',
      'Feral Instinct',
      'Attribute Score Improvement',
      'Specialty feature',
      'Fury of the Clans',
      'Specialty feature',
      'Attribute Score Improvement',
      'Brutal Critical',
      'Specialty feature',
      'Relentless Fury',
      'Attribute Score Improvement',
      'Specialty feature',
      'Unending Fury',
      'Specialty feature',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Battle Fury'],
      [1, 'Hide of the Wild'],
      [2, 'Reckless Attack'],
      [5, 'Extra Attack'],
      [7, 'Feral Instinct'],
      [10, 'Fury of the Clans'],
      [13, 'Brutal Critical'],
      [15, 'Relentless Fury'],
      [18, 'Unending Fury'],
    ],
    specialties: {
      Berserker: [
        [3, 'Twin Fury'],
        [6, 'Practiced Dual Strike'],
        [9, 'Whirlwind'],
        [11, 'Bloodlust'],
        [14, 'Blade Storm'],
        [17, 'Frenzied Defense'],
        [19, 'Unstoppable'],
      ],
      Ironclad: [
        [3, 'Iron Hide'],
        [6, 'Shoulder Charge'],
        [9, 'Stronghold Smith'],
        [11, 'Unbowed'],
        [14, 'Living Wall'],
        [17, "Malacath's Spite"],
        [19, 'Mountain of Iron'],
      ],
      Tongue: [
        [3, "Thu'um"],
        [6, 'War Cry'],
        [9, 'Two Words'],
        [11, 'Voice of the Warrior'],
        [14, 'Three Words'],
        [17, 'Call of Valor'],
        [19, 'Dragon Aspect'],
      ],
    },
  },
  Sorcerer: {
    table: [
      'Spellcasting, Binder',
      'Scroll and Ring',
      'Choose specialty',
      'Attribute Score Improvement',
      'Empowered Summons',
      'Specialty feature',
      'Soul Siphon',
      'Attribute Score Improvement',
      'Specialty feature',
      'Armored Arcanist',
      'Specialty feature',
      'Attribute Score Improvement',
      'Twin Summons',
      'Specialty feature',
      'Daedric Ward',
      'Attribute Score Improvement',
      'Specialty feature',
      'Master Conjurer',
      'Specialty feature',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Spellcasting'],
      [1, 'Binder'],
      [2, 'Scroll and Ring'],
      [5, 'Empowered Summons'],
      [7, 'Soul Siphon'],
      [10, 'Armored Arcanist'],
      [13, 'Twin Summons'],
      [15, 'Daedric Ward'],
      [18, 'Master Conjurer'],
    ],
    specialties: {
      Spellsword: [
        [3, 'Legion Training'],
        [6, 'Extra Attack'],
        [9, 'Spellstrike'],
        [11, 'Warding Reflex'],
        [14, 'Blade and Bolt'],
        [17, 'Battle Magus'],
        [19, 'Legion Champion'],
      ],
      Necromancer: [
        [3, 'Grave Binding'],
        [6, 'Soul Harvest'],
        [9, 'Bone Armor'],
        [11, 'Command the Dead'],
        [14, 'Deathly Strength'],
        [17, 'Corpse Shield'],
        [19, 'Undying'],
      ],
      Enchanter: [
        [3, 'Artificer'],
        [6, 'Soul Saver'],
        [9, 'Deep Charge'],
        [11, 'Overcharge Item'],
        [14, 'Lesser Bindings'],
        [17, 'Scroll Hoard'],
        [19, 'Master Artificer'],
      ],
    },
  },
  Bard: {
    table: [
      'Spellcasting, Bardic Tale',
      'Jack of All Trades',
      'Bardic Tale',
      'Attribute Score Improvement',
      'Well-Rehearsed',
      'Bardic Tale',
      'Song of Rest',
      'Attribute Score Improvement',
      'Bardic Tale',
      'Learned',
      'Bardic Tale',
      'Attribute Score Improvement',
      'Cutting Words',
      'Bardic Tale',
      'Learned (2)',
      'Attribute Score Improvement',
      'Bardic Tale',
      'Living Legend',
      'Bardic Tale',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Spellcasting'],
      [1, 'Bardic Tale'],
      [2, 'Jack of All Trades'],
      [5, 'Well-Rehearsed'],
      [7, 'Song of Rest'],
      [10, 'Learned'],
      [13, 'Cutting Words'],
      [15, 'Learned (2)'],
      [18, 'Living Legend'],
    ],
    specialties: {},
  },
  Assassin: {
    table: [
      'Sneak Attack, Poisoner',
      'Cunning Action',
      'Choose specialty',
      'Attribute Score Improvement',
      'Uncanny Dodge',
      'Specialty feature',
      'Evasion',
      'Attribute Score Improvement',
      'Specialty feature',
      'Writ of Execution',
      'Specialty feature',
      'Attribute Score Improvement',
      'Unseen Blade',
      'Specialty feature',
      'Silent Death',
      'Attribute Score Improvement',
      'Specialty feature',
      'Death Strike',
      'Specialty feature',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Sneak Attack'],
      [1, 'Poisoner'],
      [2, 'Cunning Action'],
      [5, 'Uncanny Dodge'],
      [7, 'Evasion'],
      [10, 'Writ of Execution'],
      [13, 'Unseen Blade'],
      [15, 'Silent Death'],
      [18, 'Death Strike'],
    ],
    specialties: {
      Agent: [
        [3, 'Cover Identity'],
        [6, 'Read the Room'],
        [9, 'Slip Away'],
        [11, 'Fast Talk'],
        [14, 'Contingency'],
        [17, 'Network'],
        [19, 'Master Spy'],
      ],
      Nightblade: [
        [3, 'Shadow Arts'],
        [6, 'Cloak of Night'],
        [9, 'Shadowstep'],
        [11, 'Spell Strike'],
        [14, 'Night Eye'],
        [17, 'Absorbing Blade'],
        [19, 'Lord of Shadows'],
      ],
    },
  },
  Monk: {
    table: [
      'Unarmored Defense, Martial Arts',
      'Disciplined Breath',
      'Choose specialty',
      'Attribute Score Improvement',
      'Extra Attack',
      'Specialty feature',
      'Evasion',
      'Attribute Score Improvement',
      'Specialty feature',
      'Purity of Body',
      'Specialty feature',
      'Attribute Score Improvement',
      'Deflect Missiles',
      'Specialty feature',
      'Second Breath',
      'Attribute Score Improvement',
      'Specialty feature',
      'Empty Body',
      'Specialty feature',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Unarmored Defense'],
      [1, 'Martial Arts'],
      [2, 'Disciplined Breath'],
      [5, 'Extra Attack'],
      [7, 'Evasion'],
      [10, 'Purity of Body'],
      [13, 'Deflect Missiles'],
      [15, 'Second Breath'],
      [18, 'Empty Body'],
    ],
    specialties: {
      'Drunken Fist': [
        [3, 'Liquid Courage'],
        [6, 'Drunken Sway'],
        [9, 'Bottle Brawler'],
        [11, 'Iron Liver'],
        [14, 'Tipsy Tumble'],
        [17, 'Intoxicating Strikes'],
        [19, 'Master of the Bottle'],
      ],
      'Psijic Mystic': [
        [3, 'Open Mind'],
        [6, 'Telekinetic Palm'],
        [9, 'Blink'],
        [11, 'Soul Grip'],
        [14, 'Psijic Ward'],
        [17, 'Slip in Time'],
        [19, 'Master of the Isle'],
      ],
      Clawdancer: [
        [3, 'Rending Claws'],
        [6, 'Wall Dancer'],
        [9, 'Pounce'],
        [11, 'Whirling Steps'],
        [14, 'Dance of the Twin Moons'],
        [17, 'Thousand Cuts'],
        [19, 'Clawmaster'],
      ],
      Graybeard: [
        [3, 'Way of the Voice'],
        [6, "Kynareth's Breath"],
        [9, 'Two Words'],
        [11, 'Calm of the Mountain'],
        [14, 'Three Words'],
        [17, 'Bend Will'],
        [19, 'Master of the Way'],
      ],
    },
  },
  Archer: {
    table: [
      'Fighting Style, Quarry',
      'Hit and Run',
      'Choose specialty',
      'Attribute Score Improvement',
      'Extra Attack',
      'Specialty feature',
      'Close Shot',
      'Attribute Score Improvement',
      'Specialty feature',
      'Pinning Shot',
      'Specialty feature',
      'Attribute Score Improvement',
      'Volley',
      'Specialty feature',
      'Eagle Eye',
      'Attribute Score Improvement',
      'Specialty feature',
      'Deadeye',
      'Specialty feature',
      'Attribute Score Improvement',
    ],
    features: [
      [1, 'Fighting Style'],
      [1, 'Quarry'],
      [2, 'Hit and Run'],
      [5, 'Extra Attack'],
      [7, 'Close Shot'],
      [10, 'Pinning Shot'],
      [13, 'Volley'],
      [15, 'Eagle Eye'],
      [18, 'Deadeye'],
    ],
    specialties: {
      Witchhunter: [
        [3, 'Hunter of the Profane'],
        [6, "Witch's Bane"],
        [9, 'Silvered Shots'],
        [11, 'Spell Breaker'],
        [14, 'Hardened Mind'],
        [17, 'Soul Snare'],
        [19, 'Scourge of Witches'],
      ],
      Scout: [
        [3, 'Pathfinder'],
        [6, 'Ambusher'],
        [9, 'Light Step'],
        [11, 'Cover of the Wild'],
        [14, 'Vanish'],
        [17, 'First Strike'],
        [19, 'Ghost of the Wilds'],
      ],
      Beastmaster: [
        [3, 'Green Pact Taming'],
        [6, 'Bonded Beast'],
        [9, 'Coordinated Hunt'],
        [11, 'Pack Leader'],
        [14, 'Shared Senses'],
        [17, 'Apex Pack'],
        [19, 'Hunt as One'],
      ],
    },
  },
};

/** The Bard's Tales: [from level, name]. */
const BOOK_TALES: readonly BookFeature[] = [
  [3, 'Loremaster'],
  [3, 'Silver Tongue'],
  [3, 'Blade Dancer'],
  [3, 'Skald'],
  [3, 'Pilgrim: Seven Graces'],
  [3, 'Pilgrim: Road-Hardened'],
  [6, "Trader's Eye"],
  [6, 'Enchanting Voice'],
  [6, 'Pilgrim: Hospitality'],
  [9, 'Battle Hymn'],
  [9, 'Master Enchanter'],
  [11, "Pilgrim: Saint's Path"],
  [11, 'Countercharm'],
  [14, 'Peerless Skill'],
  [17, 'Mantle of Majesty'],
];

const GENERIC_ROWS = ['Choose specialty', 'Specialty feature', 'Attribute Score Improvement'];

const classes = (classesJson as unknown as ClassesData).classes;
const pairs = (features: readonly { level: number; name: string }[]): BookFeature[] =>
  features.map((f) => [f.level, f.name]);

describe('classes.json against the level tables in the Classes book', () => {
  it('has the same classes', () => {
    expect(classes.map((c) => c.name)).toEqual(Object.keys(BOOK));
  });

  for (const cls of classes) {
    const book = BOOK[cls.name];

    it(`${cls.name}: class features`, () => {
      expect(pairs(cls.features)).toEqual(book.features);
    });

    it(`${cls.name}: the level table names the same features`, () => {
      expect(book.table).toHaveLength(20);
      book.table.forEach((row, i) => {
        const level = i + 1;
        const own = cls.features.filter((f) => f.level === level).map((f) => f.name);
        // From level 2 on, "Bardic Tale" means "pick a Tale".
        const generic = GENERIC_ROWS.includes(row) || (row === 'Bardic Tale' && level > 1);
        expect(own.join(', '), `level ${level}`).toBe(generic ? '' : row);
      });
    });

    it(`${cls.name}: specialties and their features`, () => {
      expect(Object.fromEntries(cls.subclasses.map((s) => [s.name, pairs(s.features)]))).toEqual(
        book.specialties,
      );
      const levels = book.table.flatMap((row, i) =>
        row === 'Choose specialty' || row === 'Specialty feature' ? [i + 1] : [],
      );
      for (const s of cls.subclasses) {
        expect([...new Set(s.features.map((f) => f.level))], s.name).toEqual(levels);
      }
    });

    for (const sub of cls.subclasses) {
      it(`a level 20 ${sub.name} gets every ${cls.name} and ${sub.name} feature`, () => {
        const entry = {
          health: { method: 'manual' as const, value: 5 },
          asi: null,
          subclassId: sub.id,
          tale: null,
          choices: {},
        };
        const gained = levelState(cls, { '3': entry }, 20).features.map((g) => g.feature.name);
        const expected = [...book.features, ...book.specialties[sub.name]].map(([, name]) => name);
        expect(gained.sort()).toEqual(expected.sort());
      });
    }
  }

  it("the Bard's Tales", () => {
    const bard = classes.find((c) => c.name === 'Bard')!;
    expect(pairs(bard.tales ?? [])).toEqual(BOOK_TALES);
  });
});
