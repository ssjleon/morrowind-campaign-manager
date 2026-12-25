import { deriveSheet } from './derive';
import { featureTabOf, featureTabs } from './feature-tabs';
import { sheetData, stateOf, testOf } from './testing';

const viewOf = (...args: Parameters<typeof testOf>) => {
  const c = testOf(...args);
  return deriveSheet(c, stateOf(c), [], sheetData);
};
const idsOf = (view: ReturnType<typeof viewOf>) =>
  featureTabs(view.features, view.shouts.length).map((t) => t.id);

describe('featureTabs', () => {
  it('leaves out the kinds a character has none of', () => {
    expect(featureTabs([], 0)).toEqual([]);
    // Block is a reaction of its own, without any feature.
    expect(featureTabs([], 0, true).map((t) => t.id)).toEqual(['reactions']);
    expect(featureTabs([{ kind: 'passive' }, { kind: 'inPlay' }], 0).map((t) => t.label)).toEqual([
      'Features & traits',
    ]);
  });

  it('orders them Powers, Toggles, Reactions, Features & traits, Shouts', () => {
    const tongue = viewOf('barbarian', 'nord', 9, {
      3: { subclassId: 'tongue', choices: { 'tongue-thuum': ['fire-breath', 'cyclone'] } },
    });
    const ids = idsOf(tongue);
    expect(ids.at(-1)).toBe('shouts');
    expect(ids).toEqual(
      ['powers', 'toggles', 'reactions', 'traits', 'shouts'].filter((id) =>
        ids.includes(id as (typeof ids)[number]),
      ),
    );
    expect(ids).toContain('toggles'); // Battle Fury
  });

  it('has Shouts only for a shouter, and lists every feature in one tab', () => {
    const mage = viewOf('mage', 'high-elf', 20, { 3: { subclassId: 'wizard' } });
    expect(idsOf(mage)).not.toContain('shouts');
    for (const f of mage.features) expect(idsOf(mage)).toContain(featureTabOf(f));
  });
});
