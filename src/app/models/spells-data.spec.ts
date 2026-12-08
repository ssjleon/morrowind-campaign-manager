import spellsJson from '../../../public/data/spells.json';
import { Spell, SpellsData } from '.';

// Checks the structured fields in spells.json (attack, save, damage, durationTurns) against
// the Spellbook text stored next to them, so the two can't drift apart.
const spells = (spellsJson as SpellsData).spells;
const byId = (id: string) => spells.find((s) => s.id === id)!;

/** Dice followed by "<type> damage", or "damage their <pool> by <dice>". */
const DAMAGE_TEXT =
  /\d+d\d+(?:-\d+)?\s+(?:\w+\s)?damage|damag(?:e|ing) their (?:\w+ )?(?:attribute )?by \d+d\d+|drain their \w+ attribute by \d+d\d+/i;
const ATTRIBUTES = [
  'strength',
  'intelligence',
  'willpower',
  'agility',
  'speed',
  'endurance',
  'personality',
  'luck',
];

describe('spells.json structured fields', () => {
  it('gives every spell all four fields', () => {
    for (const spell of spells) {
      expect(spell).toHaveProperty('attack');
      expect(spell).toHaveProperty('save');
      expect(Array.isArray(spell.damage)).toBe(true);
      expect(spell).toHaveProperty('durationTurns');
    }
  });

  it('gives damage to every spell whose text deals damage', () => {
    const missing = spells.filter((s) => DAMAGE_TEXT.test(s.description) && s.damage.length === 0);
    expect(missing.map((s) => s.id)).toEqual([]);
  });

  it('only uses dice that appear in the text', () => {
    for (const spell of spells) {
      for (const damage of spell.damage) expect(spell.description).toContain(damage.dice);
    }
  });

  it('names the damage type the text names', () => {
    for (const spell of spells) {
      for (const damage of spell.damage) {
        const text = spell.description.toLowerCase();
        switch (damage.type) {
          case 'fire':
          case 'frost':
          case 'shock':
          case 'poison':
            expect(text).toContain(`${damage.type} damage`);
            break;
          case 'magic':
            expect(text).toContain('magicka damage');
            break;
          case 'health':
          case 'fatigue':
          case 'magicka':
            expect(text).toMatch(new RegExp(`(damag(e|ing) their ${damage.type})`));
            break;
          case 'damageAttribute':
          case 'drainAttribute':
            expect(text).toContain(
              `${damage.type === 'damageAttribute' ? 'damage' : 'drain'} their ${damage.attribute} attribute`,
            );
            break;
        }
      }
    }
  });

  it('gives hit-roll spells an attack and nothing else', () => {
    const hitText = /\bon (?:a )?hit|spell attack|roll hit chance/i;
    for (const spell of spells) {
      expect([spell.id, spell.attack !== null]).toEqual([
        spell.id,
        hitText.test(spell.description),
      ]);
    }
    expect(byId('firebite').attack).toBe('melee');
    expect(byId('fireball').attack).toBe('ranged');
  });

  it('gives a save attribute to spells whose target saves, named in the text', () => {
    const withSave = spells.filter((s) => s.save !== null);
    for (const spell of withSave) {
      expect(ATTRIBUTES).toContain(spell.save);
      expect(spell.description.toLowerCase()).toContain(`${spell.save} saving throw`);
    }
    // The caster's own saves (falling) aren't against the spell's DC.
    const casterSaves = ['levitate', 'slowfall'];
    const unmarked = spells.filter(
      (s) => /saving throw/i.test(s.description) && s.save === null && !casterSaves.includes(s.id),
    );
    expect(unmarked.map((s) => s.id)).toEqual([]);
  });

  it('only uses failedSave damage on spells with a save, and halves only where the text says so', () => {
    for (const spell of spells) {
      for (const damage of spell.damage) {
        if (damage.when === 'failedSave') expect(spell.save).not.toBeNull();
        if (damage.when === 'hit') expect(spell.attack).not.toBeNull();
        if (damage.halfOnSave) expect(spell.description).toMatch(/half as much/);
      }
    }
  });

  it('takes fixed durations from the text', () => {
    const durationText = (s: Spell) =>
      /(?:for|lasts(?: for)?|or) (\d+) (?:rounds?|turns?)/i.exec(s.description)?.[1];
    for (const spell of spells.filter((s) => s.durationTurns !== null)) {
      expect([spell.id, String(spell.durationTurns)]).toEqual([spell.id, durationText(spell)]);
    }
    expect(byId('vivecs-kiss').durationTurns).toBe(60);
    expect(byId('summon-centurion-sphere').durationTurns).toBe(12);
  });

  it('matches rulebook examples', () => {
    expect(byId('firebite').damage).toEqual([
      { dice: '1d12', type: 'fire', when: 'hit', halfOnSave: false },
    ]);
    expect(byId('fire-storm')).toMatchObject({
      attack: null,
      save: 'agility',
      damage: [{ dice: '4d8', type: 'fire', when: 'failedSave', halfOnSave: true }],
    });
    expect(byId('stumble').damage).toEqual([
      {
        dice: '1d4-1',
        type: 'damageAttribute',
        attribute: 'agility',
        minimum: 1,
        when: 'hit',
        halfOnSave: false,
      },
    ]);
  });
});
