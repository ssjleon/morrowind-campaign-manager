import { maxHealth } from './health';

// The Basic Rules give the formulas but no worked Health example, so each case shows its
// own arithmetic. Hit dice: Combat d12, Stealth d10, Magic d8.
describe('maxHealth', () => {
  describe('level 1: hit die maximum + Endurance mod + Strength mod', () => {
    it('Combat (d12), End 14 (+2), Str 16 (+3): 12 + 2 + 3 = 17', () => {
      expect(maxHealth('d12', { endurance: 14, strength: 16 }, [])).toBe(17);
    });

    it('Stealth (d10), End 10 (0), Str 10 (0): 10', () => {
      expect(maxHealth('d10', { endurance: 10, strength: 10 }, [])).toBe(10);
    });

    it('Magic (d8), End 8 (-1), Str 8 (-1): 8 - 1 - 1 = 6', () => {
      expect(maxHealth('d8', { endurance: 8, strength: 8 }, [])).toBe(6);
    });
  });

  describe('each level after: hit die roll + Endurance mod', () => {
    it('Stealth level 3, End 12 (+1), Str 10: 11, then 6 + 1 and 4 + 1 = 23', () => {
      const health = maxHealth('d10', { endurance: 12, strength: 10 }, [
        { roll: 6, endurance: 12 },
        { roll: 4, endurance: 12 },
      ]);
      expect(health).toBe(11 + 7 + 5);
    });

    it('does not add the Strength mod after level 1', () => {
      const weak = maxHealth('d8', { endurance: 10, strength: 10 }, [{ roll: 5, endurance: 10 }]);
      const strong = maxHealth('d8', { endurance: 10, strength: 18 }, [{ roll: 5, endurance: 10 }]);
      expect(strong - weak).toBe(4); // only the level 1 Strength mod (+4)
    });

    it('uses the Endurance score each level had: an ASI at level 4 does not change levels 1-3', () => {
      // End 13 (+1) for levels 1-3, raised to 14 (+2) at level 4. Str 10, all rolls 7.
      // Level 1: 12 + 1 = 13. Levels 2-3: 7 + 1 = 8 each. Level 4: 7 + 2 = 9. Total 38
      // (it would be 41 if the new mod counted for every level).
      const health = maxHealth('d12', { endurance: 13, strength: 10 }, [
        { roll: 7, endurance: 13 },
        { roll: 7, endurance: 13 },
        { roll: 7, endurance: 14 },
      ]);
      expect(health).toBe(38);
    });

    it('gives at least 1 Health per level, even with a low roll and a negative mod', () => {
      // End 6 (-2), Str 10. Level 1: 8 - 2 = 6.
      // Rolls 1, 2, 3 give -1, 0 and 1, each raised to at least 1: 6 + 1 + 1 + 1 = 9.
      const health = maxHealth('d8', { endurance: 6, strength: 10 }, [
        { roll: 1, endurance: 6 },
        { roll: 2, endurance: 6 },
        { roll: 3, endurance: 6 },
      ]);
      expect(health).toBe(9);
    });
  });
});
