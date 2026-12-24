import { Shout } from '../models';
import {
  oncePerLongRest,
  shoutDice,
  shoutText,
  VOICE_KEY,
  voiceAfterShout,
  voiceState,
  voiceStepped,
} from './shouts';
import classesJson from '../../../public/data/classes.json';

const shouts = (classesJson as unknown as { shouts: Shout[] }).shouts;
const byId = (id: string) => shouts.find((s) => s.id === id)!;

describe('shouts', () => {
  it('reads the Voice from powerUses: absent or out of range = ready', () => {
    expect(voiceState({})).toBe(0);
    expect(voiceState({ [VOICE_KEY]: 2 })).toBe(2);
    expect(voiceState({ [VOICE_KEY]: 7 })).toBe(0);
  });

  it("Kynareth's Breath: 3 words -> 1d4 rounds; shorter -> the start of your next turn", () => {
    expect(voiceStepped(3)).toBe(2);
    expect(voiceStepped(2)).toBe(4);
    expect(voiceStepped(1)).toBe(4);
    expect(voiceStepped(4)).toBeNull();
    expect(voiceStepped(0)).toBeNull();
  });

  it('three words lock the Voice, except with Dragon Aspect on or Throw Voice', () => {
    const fire = byId('fire-breath');
    expect([1, 2, 3].map((w) => voiceAfterShout(fire, w as 1 | 2 | 3, false))).toEqual([1, 2, 3]);
    expect(voiceAfterShout(fire, 3, true)).toBe(4);
    expect(voiceAfterShout(byId('throw-voice'), 3, false)).toBe(4);
  });

  it('finds the dice of each word count (Fire Breath 2d6 / 4d6 / 8d6)', () => {
    const fire = byId('fire-breath');
    expect([1, 2, 3].map((w) => shoutDice(shoutText(fire, w as 1 | 2 | 3)))).toEqual([
      '2d6',
      '4d6',
      '8d6',
    ]);
    expect(shoutDice(byId('unrelenting-force').effects.oneWord)).toBeNull();
  });

  it('Storm Call and Call of Valor are once per long rest', () => {
    expect(shouts.filter(oncePerLongRest).map((s) => s.id)).toEqual([
      'storm-call',
      'call-of-valor',
    ]);
  });
});
