import creaturesJson from '../../../public/data/creatures.json';
import { CreaturesData } from '../models';
import {
  creatureInitiativeMod,
  hasInitiativeAdvantage,
  rollCreatureInitiative,
} from './creature-initiative';
import { dice } from './testing';

const data = creaturesJson as unknown as CreaturesData;
const creature = (id: string) => data.creatures.find((c) => c.id === id)!;

describe('creature initiative (Basic Rules: d20 + Agility mod)', () => {
  it('adds the Agility mod: Ancestral Ghost, Agility 14 → +2', () => {
    const ghost = creature('ancestral-ghost');
    expect(ghost.attributes.agility).toBe(14);
    expect(creatureInitiativeMod(ghost.attributes.agility)).toBe(2);
    const roll = rollCreatureInitiative(
      { initiativeMod: creatureInitiativeMod(14), advantage: false },
      dice([11, 20]),
    );
    expect(roll.total).toBe(13);
    expect(roll.detail).toBe('d20 (11) + Agi 2 = 13');
  });

  it('subtracts a negative mod (Agility 7 → -2)', () => {
    const roll = rollCreatureInitiative(
      { initiativeMod: creatureInitiativeMod(7), advantage: false },
      dice([5, 20]),
    );
    expect(roll.total).toBe(3);
  });

  it('rolls with advantage for Feral Instinct and keeps the higher die', () => {
    const barbarian = data.npcTemplates
      .find((t) => t.id === 'barbarian')!
      .ranks.find((r) => r.rank === 'Barbarian')!;
    expect(hasInitiativeAdvantage(barbarian.traits)).toBe(true);
    const roll = rollCreatureInitiative(
      { initiativeMod: 1, advantage: true },
      dice([4, 20], [17, 20]),
    );
    expect(roll.total).toBe(18);
    expect(roll.diceText).toBe('4 / 17 → 17');
  });

  it('gives no advantage to ordinary traits', () => {
    expect(hasInitiativeAdvantage(creature('ancestral-ghost').traits)).toBe(false);
    expect(hasInitiativeAdvantage(undefined)).toBe(false);
  });
});
