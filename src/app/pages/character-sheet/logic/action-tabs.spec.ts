import { actionTabs, ActionTabsInput, quickFeatures } from './action-tabs';
import { FeatureView } from './derive';

function feature(patch: Partial<FeatureView>): FeatureView {
  return {
    key: 'feature:x',
    name: 'X',
    text: '',
    kind: 'power',
    automated: true,
    uses: null,
    action: 'action',
    cost: {},
    on: false,
    choice: null,
    choiceKind: null,
    fortifies: [],
    duration: null,
    trigger: null,
    reason: null,
    results: [],
    onEnd: [],
    dcs: [],
    rollButtons: [],
    freeCastSpells: [],
    freesVoice: false,
    followUp: [],
    problem: null,
    ...patch,
  } as FeatureView;
}

const none: ActionTabsInput = {
  features: [],
  shoutCount: 0,
  effectCount: 0,
  conditionCount: 0,
  defenseCount: 0,
  diseaseCount: 0,
  wornCount: 0,
  creatureCount: 0,
  canTame: false,
};

const uses = (left: number) => ({ max: 2, used: 2 - left, left, reset: 'long' as const });

describe('actionTabs', () => {
  it('leaves Powers out when there is nothing to list, and counts nothing', () => {
    const tabs = actionTabs(none);
    expect(tabs.map((t) => t.id)).toEqual(['attacks', 'exertions', 'fortify', 'afflictions']);
    expect(tabs.every((t) => !t.count)).toBe(true);
  });

  it('shows Powers with the powers that have uses left', () => {
    const tabs = actionTabs({
      ...none,
      features: [
        feature({ key: 'a', uses: uses(1) }),
        feature({ key: 'b', uses: uses(0) }),
        feature({ key: 'c', kind: 'passive' }),
      ],
    });
    expect(tabs[0]).toMatchObject({ id: 'powers', count: 1, countLabel: 'with uses left' });
  });

  it('shows Shouts after Powers, once a shout is known', () => {
    expect(actionTabs({ ...none, shoutCount: 1 })[0].id).toBe('shouts');
    const both = actionTabs({ ...none, shoutCount: 2, features: [feature({ uses: uses(1) })] });
    expect(both.slice(0, 3).map((t) => t.id)).toEqual(['powers', 'shouts', 'attacks']);
  });

  it('counts Fortify effects with toggles that are on, and conditions with defenses', () => {
    const tabs = actionTabs({
      ...none,
      features: [feature({ kind: 'toggle', on: true })],
      effectCount: 2,
      conditionCount: 1,
      defenseCount: 1,
    });
    expect(tabs.find((t) => t.id === 'fortify')!.count).toBe(3);
    expect(tabs.find((t) => t.id === 'afflictions')!.count).toBe(2);
  });
});

describe('quickFeatures', () => {
  it('keeps powers with uses or a cost, not passive ones or short rest options', () => {
    const list = quickFeatures([
      feature({ key: 'a', uses: uses(1) }),
      feature({ key: 'b', cost: { fatigue: 2 } }),
      feature({ key: 'c' }),
      feature({ key: 'd', kind: 'passive', uses: uses(1) }),
      feature({ key: 'e', uses: uses(1), action: 'shortRest' }),
    ]);
    expect(list.map((f) => f.key)).toEqual(['a', 'b']);
  });
});
