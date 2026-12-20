import creaturesJson from '../../../public/data/creatures.json';
import { CreaturesData } from '../models';
import {
  enemyCheckParts,
  enemySaveParts,
  listedSaves,
  listedSkills,
  modeTraits,
  parseRollText,
} from './stat-block-rolls';
import { parseDice } from './dice-expression';

const data = creaturesJson as unknown as CreaturesData;
const blocks = [...data.creatures, ...data.npcTemplates.flatMap((t) => t.ranks), ...data.namedNpcs];
const texts = blocks.flatMap((b) => [
  ...b.actions.map((a) => a.text),
  ...('reactions' in b ? b.reactions.map((r) => r.text) : []),
  ...('spells' in b ? b.spells.map((s) => s[1]) : []),
]);

describe('reading the rolls in a stat block', () => {
  it('reads a weapon attack with its average and damage type', () => {
    expect(
      parseRollText(
        'Melee attack: +4 to hit, reach 5 ft. Hit: 6 (1d6 + 2) frost damage, and the target loses 2 fatigue.',
      ),
    ).toEqual({
      hit: { bonus: 4, label: 'Melee attack' },
      save: null,
      damage: [{ dice: '1d6+2', average: 6, type: 'frost' }],
      healing: null,
      other: [],
    });
  });

  it('reads spell attacks, saves for half, untyped damage and the minus sign', () => {
    const fire = parseRollText('ranged spell attack +4, range 120 ft. Hit: 1d10 fire damage.');
    expect(fire.hit).toEqual({ bonus: 4, label: 'Ranged spell attack' });
    expect(fire.damage).toEqual([{ dice: '1d10', average: null, type: 'fire' }]);
    const cone = parseRollText(
      'As the spell: 30 ft cone, 4d8 frost damage, DC 14 Agility saving throw for half.',
    );
    expect(cone.save).toEqual({ dc: 14, attribute: 'agility', half: true });
    expect(cone.damage[0].type).toBe('frost');
    expect(parseRollText('melee spell attack +6. Hit: 2d8 damage.').damage[0].type).toBeNull();
    expect(
      parseRollText('a creature within 60 ft. DC 14 Personality save or charmed for 1 hour.').save,
    ).toEqual({ dc: 14, attribute: 'personality', half: false });
    expect(
      parseRollText('self. Physical attacks against it have disadvantage for 1d4−1 rounds.').other,
    ).toEqual([{ dice: '1d4-1', label: 'rounds' }]);
  });

  it('reads healing', () => {
    expect(parseRollText('Drinks a crude potion and regains 7 (2d6) Health.').healing).toBe('2d6');
    expect(parseRollText('self. Regain 1d12 Health.').healing).toBe('1d12');
  });

  it('reads every attack and DC in the Bestiary, and every dice expression is rollable', () => {
    for (const text of texts) {
      const parsed = parseRollText(text);
      if (/attack:? [+−-]\d+/i.test(text)) expect(parsed.hit, text).not.toBeNull();
      if (/\bDC \d+ \w+ sav/i.test(text)) expect(parsed.save, text).not.toBeNull();
      if (parsed.hit && /Hit: \d* ?\(?\d+d\d+/.test(text)) {
        expect(parsed.damage.length, text).toBeGreaterThan(0);
      }
      for (const d of [...parsed.damage.map((x) => x.dice), ...parsed.other.map((x) => x.dice)]) {
        expect(() => parseDice(d), text).not.toThrow();
      }
    }
  });
});

describe("an enemy's checks and saves", () => {
  it('uses the listed save bonus, otherwise the attribute mod', () => {
    expect(listedSaves('Strength +6, Endurance +6')).toEqual({ strength: 6, endurance: 6 });
    expect(enemySaveParts('strength', 17, 'Strength +6')).toEqual([
      { label: 'Str save', value: 6 },
    ]);
    expect(enemySaveParts('agility', 12, 'Strength +6')).toEqual([{ label: 'Agi', value: 1 }]);
    expect(enemyCheckParts('luck', 8)).toEqual([{ label: 'Lck', value: -1 }]);
  });

  it('reads the listed skills', () => {
    expect(listedSkills('Athletics +3, Armorer +6, Hand-to-hand +4')).toEqual([
      { name: 'Athletics', bonus: 3 },
      { name: 'Armorer', bonus: 6 },
      { name: 'Hand-to-hand', bonus: 4 },
    ]);
    for (const b of blocks) {
      const count = (b.skills ?? '').split(',').filter((s) => s.trim()).length;
      expect(listedSkills(b.skills).length, b.skills ?? '').toBe(count);
    }
  });

  it('turns "advantage on ..." traits into hints, not attacks against it', () => {
    expect(
      modeTraits([
        { name: 'Magic Resistance', text: 'Advantage on saving throws against spells.' },
        { name: 'Pack', text: 'Attacks against it have disadvantage while it hides.' },
        { name: 'Feral Instinct', text: 'Has advantage on initiative rolls.' },
      ]),
    ).toEqual([
      {
        mode: 'advantage',
        source: 'Magic Resistance',
        situation: 'on saving throws against spells',
      },
    ]);
  });
});
