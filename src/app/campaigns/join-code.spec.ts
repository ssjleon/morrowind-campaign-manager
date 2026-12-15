import {
  freeJoinCode,
  inviteLink,
  JOIN_CODE_ALPHABET,
  joinCodeProblem,
  newJoinCode,
  normalizeJoinCode,
  spacedJoinCode,
} from './join-code';

describe('join codes', () => {
  it('has no look-alikes (0/O, 1/I/L)', () => {
    for (const c of '0O1IL') expect(JOIN_CODE_ALPHABET).not.toContain(c);
  });

  it('makes 6 characters from the alphabet', () => {
    const values = [0, 0.5, 0.999, 0.2, 0.75, 0.01];
    let i = 0;
    const code = newJoinCode(() => values[i++]);
    expect(code).toHaveLength(6);
    expect(code[0]).toBe('A');
    expect(code[2]).toBe('9');
    expect(joinCodeProblem(code)).toBeNull();
  });

  it('reads what the player typed: case, spaces and dashes', () => {
    expect(normalizeJoinCode(' abc 23-4 ')).toBe('ABC234');
  });

  it('explains a wrong code', () => {
    expect(joinCodeProblem('')).toContain('Enter');
    expect(joinCodeProblem('ABC23')).toContain('6 characters');
    expect(joinCodeProblem('ABC0O1')).toContain('no 0, O, 1, I or L');
  });

  it('spaces a code and builds the invite link', () => {
    expect(spacedJoinCode('ABC234')).toBe('ABC 234');
    expect(inviteLink('https://x.web.app', 'ABC234')).toBe('https://x.web.app/join/ABC234');
  });

  it('draws again while a code is taken', async () => {
    const taken = vi.fn(async (code: string) => code.startsWith('A'));
    const values = [0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    let i = 0;
    const code = await freeJoinCode(taken, () => values[i++]);
    expect(taken).toHaveBeenCalledTimes(2);
    expect(code.startsWith('A')).toBe(false);
    await expect(
      freeJoinCode(
        async () => true,
        () => 0,
        3,
      ),
    ).rejects.toThrow();
  });
});
