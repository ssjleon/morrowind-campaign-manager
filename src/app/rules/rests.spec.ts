import {
  hitDiceAvailable,
  hitDieHealing,
  longRest,
  parsePowerUses,
  RestState,
  shortRest,
} from './rests';

const max = { health: 20, magicka: 30, fatigue: 12 };
const tired: RestState = {
  current: { health: 4, magicka: 2, fatigue: 1 },
  hitDiceSpent: 1,
  powerUses: { 'race:Adrenaline Rush': 1, 'birthsign:Lover’s Kiss': 1 },
};

describe('parsePowerUses', () => {
  it('reads the race and birthsign uses texts', () => {
    expect(parsePowerUses('1 per long rest')).toEqual({ max: 1, recharge: 'long' });
    expect(parsePowerUses('1 per day')).toEqual({ max: 1, recharge: 'long' });
    expect(parsePowerUses('2 per short rest')).toEqual({ max: 2, recharge: 'short' });
    expect(parsePowerUses(undefined)).toBeNull();
    expect(parsePowerUses('at will')).toBeNull();
  });
});

describe('hit dice', () => {
  it('gives one hit die per level, minus those spent', () => {
    expect(hitDiceAvailable(3, 1)).toBe(2);
    expect(hitDiceAvailable(1, 1)).toBe(0);
  });

  it('heals the roll + Endurance mod, at least 1', () => {
    expect(hitDieHealing(7, 2)).toBe(9);
    expect(hitDieHealing(1, -2)).toBe(1);
  });
});

describe('shortRest', () => {
  it('restores fatigue in full, heals with the hit dice spent, and keeps magicka', () => {
    const after = shortRest(tired, max, [6], 1);
    expect(after.current).toEqual({ health: 11, magicka: 2, fatigue: 12 });
    expect(after.hitDiceSpent).toBe(2);
    expect(after.healed).toBe(7);
  });

  it('never heals above the maximum', () => {
    const after = shortRest(tired, max, [12, 12], 3);
    expect(after.current.health).toBe(20);
    expect(after.healed).toBe(16);
  });

  it('keeps long-rest powers used', () => {
    expect(shortRest(tired, max, [], 0).powerUses).toEqual(tired.powerUses);
  });
});

describe('longRest', () => {
  it('restores everything: health, magicka, fatigue, hit dice and every power', () => {
    expect(longRest(tired, max, [])).toEqual({
      current: { health: 20, magicka: 30, fatigue: 12 },
      hitDiceSpent: 0,
      powerUses: {},
    });
  });

  it('gives The Atronach no magicka back', () => {
    const after = longRest(tired, max, [{ type: 'noRestMagickaRecovery' }]);
    expect(after.current.magicka).toBe(2);
    expect(after.current.health).toBe(20);
  });
});
