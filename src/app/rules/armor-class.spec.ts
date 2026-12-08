import {
  ArmorData,
  ArmorSlot,
  AttributeId,
  BirthsignsData,
  ClassesData,
  FightingStyle,
  Modifier,
} from '../models';
import armorJson from '../../../public/data/armor.json';
import birthsignsJson from '../../../public/data/birthsigns.json';
import classesJson from '../../../public/data/classes.json';
import rules from '../../../public/data/rules.json';
import {
  WornArmorPiece,
  armorBonus,
  armorClass,
  armorClassParts,
  hasHeavierPieces,
  paysHeavyArmorFatigue,
  totalArmorPoints,
} from './armor-class';

// The JSON imports are cast to the model types, so string fields like `type` become unions.
const armor = armorJson as ArmorData;
const birthsigns = birthsignsJson as BirthsignsData;
const examples = rules.armorClass.examples;

/** The real pieces from armor.json, e.g. piece('steel', 'cuirass'). */
function piece(setId: string, slot: ArmorSlot): WornArmorPiece {
  const set = armor.armorSets.find((s) => s.id === setId)!;
  const found = set.pieces.find((p) => p.slot === slot)!;
  return { slot, type: set.type, armorPoints: found.armorPoints };
}

/** Pieces for the given slots; pauldron and gauntlet are added twice (one per side). */
function pieces(setId: string, slots: ArmorSlot[]): WornArmorPiece[] {
  return slots.flatMap((slot) =>
    slot === 'pauldron' || slot === 'gauntlet'
      ? [piece(setId, slot), piece(setId, slot)]
      : [piece(setId, slot)],
  );
}

const FULL_SET: ArmorSlot[] = ['cuirass', 'helm', 'pauldron', 'gauntlet', 'greaves', 'boots'];
const ALL_BUT_CUIRASS = FULL_SET.slice(1);

/** All attribute mods 0 except the ones given. */
function mods(given: Partial<Record<AttributeId, number>>): Record<AttributeId, number> {
  return {
    strength: 0,
    intelligence: 0,
    willpower: 0,
    agility: 0,
    speed: 0,
    endurance: 0,
    personality: 0,
    luck: 0,
    ...given,
  };
}

const NORD_HEAVY_ARMOR: Modifier = { type: 'skill', skill: 'Heavy Armor', value: 1 };

describe('armorBonus', () => {
  it.each([
    [0, 0],
    [9, 0],
    [10, 1],
    [49, 4],
    [52, 5],
  ])('%i armor points give +%i', (points, bonus) => {
    expect(armorBonus(points)).toBe(bonus);
  });
});

describe('armorClass: rules.json examples', () => {
  // Each case builds the worn pieces for one example, in the same order as rules.json.
  const nord = { attributeMods: mods({ endurance: 2 }), modifiers: [NORD_HEAVY_ARMOR] };
  const cases = [
    { ...nord, pieces: pieces('steel', FULL_SET) },
    {
      ...nord,
      pieces: [piece('ebony', 'cuirass'), ...pieces('steel', ALL_BUT_CUIRASS)],
    },
    {
      ...nord,
      pieces: [
        ...pieces('ebony', ['cuirass', 'greaves']),
        ...pieces('steel', ['helm', 'pauldron', 'gauntlet', 'boots']),
      ],
    },
    {
      attributeMods: mods({ agility: 3, endurance: 1 }),
      pieces: [
        ...pieces('bonemold', ['cuirass', 'greaves']),
        ...pieces('chitin', ['helm', 'pauldron', 'gauntlet', 'boots']),
      ],
    },
    {
      attributeMods: mods({ agility: 4, endurance: 1 }),
      pieces: [piece('glass', 'cuirass'), ...pieces('daedric', ALL_BUT_CUIRASS)],
    },
  ];

  it('has one case per example', () => {
    expect(cases.length).toBe(examples.length);
  });

  describe.each(examples.map((example, i) => [example.description, example, cases[i]] as const))(
    '%s',
    (_, example, input) => {
      it(`has ${example.armorPoints} armor points, +${example.armorBonus}`, () => {
        expect(totalArmorPoints(input.pieces)).toBe(example.armorPoints);
        expect(armorBonus(example.armorPoints)).toBe(example.armorBonus);
      });

      it(`has AC ${example.ac}`, () => {
        expect(armorClass(input)).toBe(example.ac);
      });
    },
  );

  it('the Glass + Daedric example would be 21 with Agility (the heavier-pieces rule matters)', () => {
    expect(hasHeavierPieces(cases[4].pieces)).toBe(true);
    expect(hasHeavierPieces(cases[3].pieces)).toBe(false);
  });
});

describe('armorClass: other rules', () => {
  it('unarmored is 10 + Speed mod', () => {
    expect(armorClass({ pieces: [], attributeMods: mods({ speed: 2, agility: 4 }) })).toBe(12);
  });

  it('adds a racial Unarmored bonus only when unarmored', () => {
    const modifiers: Modifier[] = [{ type: 'skill', skill: 'Unarmored', value: 1 }];
    const attributeMods = mods({ speed: 1, endurance: 2 });
    expect(armorClass({ pieces: [], attributeMods, modifiers })).toBe(12);
    expect(armorClass({ pieces: pieces('steel', FULL_SET), attributeMods, modifiers })).toBe(16);
  });

  it('adds shield AC, armored or not', () => {
    const attributeMods = mods({ endurance: 2, speed: 1 });
    expect(armorClass({ pieces: pieces('steel', FULL_SET), attributeMods, shieldAc: 2 })).toBe(18);
    expect(armorClass({ pieces: [], attributeMods, shieldAc: 2 })).toBe(13);
  });

  it('only counts the racial bonus of the armor type, not of other pieces worn', () => {
    // Glass cuirass with Steel boots: Light armor type, so Heavy Armor +1 does not apply.
    const input = {
      pieces: [piece('glass', 'cuirass'), piece('steel', 'boots')], // 19 points, +1
      attributeMods: mods({ agility: 2 }),
      modifiers: [NORD_HEAVY_ARMOR],
    };
    expect(armorClass(input)).toBe(10 + 2 + 1);
  });

  describe('without a cuirass', () => {
    it('uses the type of the piece with the most armor points', () => {
      // Steel helm (Heavy, 4) and Chitin boots (Light, 2): Heavy, so Endurance.
      const input = {
        pieces: [piece('steel', 'helm'), piece('chitin', 'boots')],
        attributeMods: mods({ agility: 3, endurance: 1 }),
      };
      expect(armorClass(input)).toBe(10 + 1 + 0);
    });

    it('on a tie between types, uses the higher governing mod', () => {
      // A Heavy helm and Light boots worth 4 points each (no armor.json pair ties like this).
      const tie: WornArmorPiece[] = [
        { slot: 'helm', type: 'Heavy', armorPoints: 4 },
        { slot: 'boots', type: 'Light', armorPoints: 4 },
      ];
      expect(armorClass({ pieces: tie, attributeMods: mods({ agility: 3, endurance: 1 }) })).toBe(
        10 + 3,
      );
      expect(armorClass({ pieces: tie, attributeMods: mods({ agility: 1, endurance: 2 }) })).toBe(
        10 + 2,
      );
    });

    it('never applies the heavier-pieces rule', () => {
      expect(hasHeavierPieces(pieces('daedric', ALL_BUT_CUIRASS))).toBe(false);
    });
  });

  describe('encumbrance', () => {
    const lightArmor = {
      pieces: pieces('glass', FULL_SET), // 50 points, +5
      attributeMods: mods({ agility: 3, endurance: 1 }),
    };

    it.each([
      ['Light', 18],
      ['Burdened', 18],
      ['Heavy', 17],
      ['Overloaded', 17],
    ] as const)('%s gives AC %i in Light armor (Agility)', (encumbrance, ac) => {
      expect(armorClass({ ...lightArmor, encumbrance })).toBe(ac);
    });

    it('does not lower AC from Endurance', () => {
      const input = { pieces: pieces('steel', FULL_SET), attributeMods: mods({ endurance: 2 }) };
      expect(armorClass({ ...input, encumbrance: 'Overloaded' })).toBe(16);
    });

    it('lowers Agility before picking the lower mod for heavier pieces', () => {
      // Glass cuirass + Daedric: lower of Agility 1 (-1 = 0) and Endurance 1 is 0.
      const input = {
        pieces: [piece('glass', 'cuirass'), ...pieces('daedric', ALL_BUT_CUIRASS)],
        attributeMods: mods({ agility: 1, endurance: 1 }),
      };
      expect(armorClass(input)).toBe(10 + 1 + 7);
      expect(armorClass({ ...input, encumbrance: 'Heavy' })).toBe(10 + 0 + 7);
    });
  });

  describe('The Thief (Agility again in Light armor)', () => {
    const thief = birthsigns.birthsigns.find((b) => b.id === 'the-thief')!.modifiers;
    const attributeMods = mods({ agility: 3, endurance: 1 });

    it('adds Agility a second time in Light armor', () => {
      const input = { pieces: pieces('glass', FULL_SET), attributeMods, modifiers: thief };
      expect(armorClass(input)).toBe(10 + 3 + 5 + 3);
    });

    it('does nothing in Medium armor or unarmored', () => {
      expect(
        armorClass({ pieces: pieces('bonemold', FULL_SET), attributeMods, modifiers: thief }),
      ).toBe(10 + 1 + 3);
      expect(armorClass({ pieces: [], attributeMods, modifiers: thief })).toBe(10);
    });

    it.each(['Heavy', 'Overloaded'] as const)(
      'takes the %s encumbrance penalty only once',
      (encumbrance) => {
        const input = { pieces: pieces('glass', FULL_SET), attributeMods, modifiers: thief };
        expect(armorClass({ ...input, encumbrance })).toBe(10 + 2 + 5 + 3);
      },
    );
  });
});

describe('paysHeavyArmorFatigue', () => {
  it('pays with a Heavy cuirass, even if the rest is Light', () => {
    expect(
      paysHeavyArmorFatigue([piece('steel', 'cuirass'), ...pieces('chitin', ALL_BUT_CUIRASS)]),
    ).toBe(true);
  });

  it('pays when more than half the points are Heavy (Glass cuirass + Daedric)', () => {
    expect(
      paysHeavyArmorFatigue([piece('glass', 'cuirass'), ...pieces('daedric', ALL_BUT_CUIRASS)]),
    ).toBe(true);
  });

  it('does not pay in Medium/Light mixes or unarmored', () => {
    expect(paysHeavyArmorFatigue(pieces('bonemold', FULL_SET))).toBe(false);
    expect(paysHeavyArmorFatigue([])).toBe(false);
  });
});

describe('armorClass with class features (Classes book)', () => {
  const classes = (classesJson as ClassesData).classes;
  const cls = (id: string) => classes.find((c) => c.id === id)!;
  const style = (classId: string, name: string): FightingStyle => {
    const choice = cls(classId).levelOneChoice;
    if (choice?.kind !== 'fightingStyle') throw new Error(`${classId} has no fighting style`);
    return choice.options.find((s) => s.name === name)!;
  };
  const attributeMods = mods({ speed: 1, endurance: 3, agility: 2 });

  describe('Barbarian, Hide of the Wild: 10 + Speed mod + Endurance mod', () => {
    const unarmoredDefense = cls('barbarian').unarmoredDefense;

    it('adds Endurance with no armor', () => {
      expect(armorClass({ pieces: [], attributeMods, unarmoredDefense })).toBe(10 + 1 + 3);
    });

    it('can still use a shield', () => {
      expect(armorClass({ pieces: [], attributeMods, unarmoredDefense, shieldAc: 2 })).toBe(
        10 + 1 + 3 + 2,
      );
    });

    it('does nothing while armor is worn', () => {
      const worn = pieces('chitin', FULL_SET);
      expect(armorClass({ pieces: worn, attributeMods, unarmoredDefense })).toBe(
        armorClass({ pieces: worn, attributeMods }),
      );
    });
  });

  describe('Monk, Unarmored Defense: 10 + Speed mod + Agility mod, no shield', () => {
    const unarmoredDefense = cls('monk').unarmoredDefense;

    it('adds Agility with no armor and no shield', () => {
      expect(armorClass({ pieces: [], attributeMods, unarmoredDefense })).toBe(10 + 1 + 2);
    });

    it('loses the Agility bonus while holding a shield', () => {
      expect(armorClass({ pieces: [], attributeMods, unarmoredDefense, shieldAc: 2 })).toBe(
        10 + 1 + 2,
      );
    });

    it('takes the Heavy encumbrance penalty on that Agility', () => {
      expect(
        armorClass({ pieces: [], attributeMods, unarmoredDefense, encumbrance: 'Heavy' }),
      ).toBe(10 + 1 + 1);
    });
  });

  describe('Fighting Styles', () => {
    it('Skirmisher: +1 in no armor and in Light armor, not in Medium', () => {
      const fightingStyle = style('archer', 'Skirmisher');
      expect(armorClass({ pieces: [], attributeMods, fightingStyle })).toBe(10 + 1 + 1);
      const light = pieces('chitin', FULL_SET);
      const medium = pieces('bonemold', FULL_SET);
      expect(armorClass({ pieces: light, attributeMods, fightingStyle })).toBe(
        armorClass({ pieces: light, attributeMods }) + 1,
      );
      expect(armorClass({ pieces: medium, attributeMods, fightingStyle })).toBe(
        armorClass({ pieces: medium, attributeMods }),
      );
    });

    it('Sword and Board: +1 only while holding a shield', () => {
      const fightingStyle = style('warrior', 'Sword and Board');
      expect(armorClass({ pieces: [], attributeMods, fightingStyle })).toBe(10 + 1);
      expect(armorClass({ pieces: [], attributeMods, fightingStyle, shieldAc: 2 })).toBe(
        10 + 1 + 2 + 1,
      );
    });

    it('styles without an AC bonus change nothing', () => {
      const fightingStyle = style('warrior', 'Duelist');
      expect(armorClass({ pieces: [], attributeMods, fightingStyle })).toBe(10 + 1);
    });
  });
});

describe('armorClassParts (the AC breakdown)', () => {
  it('labels each part of the first rules.json example (Nord, full Steel: 17)', () => {
    const parts = armorClassParts({
      pieces: pieces('steel', FULL_SET),
      attributeMods: mods({ endurance: 2 }),
      modifiers: [NORD_HEAVY_ARMOR],
    });
    expect(parts).toEqual([
      { label: 'Base', value: 10 },
      { label: 'End', value: 2 },
      { label: 'Heavy armor', value: 4 },
      { label: 'Racial', value: 1 },
    ]);
  });

  it('shows the unarmored formula, the class defense and Fortify AC effects', () => {
    const parts = armorClassParts({
      pieces: [],
      attributeMods: mods({ speed: 2, endurance: 3 }),
      unarmoredDefense: { attribute: 'endurance', shieldAllowed: true },
      effects: 4,
    });
    expect(parts).toEqual([
      { label: 'Base', value: 10 },
      { label: 'Spd', value: 2 },
      { label: 'Unarmored defense (End)', value: 3 },
      { label: 'Effects', value: 4 },
    ]);
    expect(armorClass({ pieces: [], attributeMods: mods({ speed: 2 }), effects: 4 })).toBe(16);
  });
});
