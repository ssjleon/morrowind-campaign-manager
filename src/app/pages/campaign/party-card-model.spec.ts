import { deriveSheet } from '../character-sheet/logic/derive';
import { playStateOf, sheetCatalog } from '../character-sheet/logic/sheet-data';
import { fullCatalog, item, sheetData, testCharacter } from '../character-sheet/logic/testing';
import { partyCard } from './party-card-model';

describe('partyCard', () => {
  const spells = new Map(sheetData.spells.spells.map((s) => [s.id, s]));

  /** The card, with the view the sheet itself derives for the same character. */
  function cardOf(
    overrides: object = {},
    items = [{ ...item('iron-dagger', { equipped: true }), id: 'i1' }],
  ) {
    const character = testCharacter({ name: 'Manami' }, overrides);
    const state = playStateOf(character);
    const view = deriveSheet(
      character,
      state,
      items,
      sheetData,
      sheetCatalog([...fullCatalog.values()], items, spells),
    );
    return { card: partyCard(character, view, state, 'Alice'), view };
  }

  it("takes every number from the sheet's own view", () => {
    const { card, view } = cardOf({ tempHealth: 4 });
    expect(card).toMatchObject({
      name: 'Manami',
      playerName: 'Alice',
      raceName: view.race.name,
      className: view.cls.name,
      level: view.level,
      ac: view.ac.total,
      tempHealth: 4,
      down: null,
    });
    expect(card.pools).toEqual([
      { pool: 'health', current: view.pools.health.current, max: view.pools.health.max },
      { pool: 'magicka', current: view.pools.magicka.current, max: view.pools.magicka.max },
      { pool: 'fatigue', current: view.pools.fatigue.current, max: view.pools.fatigue.max },
    ]);
    expect(card.passives).toEqual(view.passives.map((p) => ({ name: p.name, total: p.total })));
  });

  it('shows the maximum when the saved magicka is above it', () => {
    // Saved at the old maximum of a High Elf with The Mage (48); it is 32 now.
    const { card } = cardOf({
      resources: { health: 9, magicka: 48, fatigue: 11, hitDiceSpent: 0 },
    });
    expect(card.pools).toContainEqual({ pool: 'magicka', current: 32, max: 32 });
  });

  it('at 0 Health: the death saves and their status, and the automatic conditions', () => {
    const { card } = cardOf({
      resources: { health: 0, magicka: null, fatigue: null },
      deathSaves: { successes: 3, failures: 1, massive: false },
    });
    expect(card.down).toEqual({ successes: 3, failures: 1, status: 'stable', massive: false });
    expect(card.badges.map((b) => b.name)).toEqual(
      expect.arrayContaining(['Unconscious', 'Paralyzed', 'Prone']),
    );
    const dead = cardOf({
      resources: { health: 0, magicka: null, fatigue: null },
      deathSaves: { successes: 2, failures: 3, massive: true },
    }).card;
    expect(dead.down).toMatchObject({ status: 'dead', massive: true });
  });

  it('Collapsed at 0 Fatigue, and added afflictions', () => {
    const { card } = cardOf({
      resources: { health: null, magicka: null, fatigue: 0 },
      conditions: [{ id: 'blinded', source: 'Ash', duration: '1 minute' }],
      addedDefenses: [
        {
          id: 'd1',
          defense: 'resistance',
          type: 'frost',
          source: 'Ring',
          duration: null,
          resistEffect: false,
        },
      ],
    });
    const names = card.badges.map((b) => b.name);
    expect(names).toEqual(expect.arrayContaining(['Collapsed', 'Blinded', 'Resistance to Frost']));
    expect(card.badges.find((b) => b.name === 'Blinded')!.duration).toBe('1 minute');
  });
});
