import {
  checkPassword,
  FALLBACK_POLICY,
  missingRequirements,
  PasswordCheck,
  policyFromFirebase,
} from './password-policy';

const metById = (checks: PasswordCheck[]) => Object.fromEntries(checks.map((c) => [c.id, c.met]));

describe('checkPassword (fallback policy: 8+ characters, upper, lower, number)', () => {
  it('lists the four requirements, none met for an empty password', () => {
    const checks = checkPassword('', FALLBACK_POLICY);
    expect(checks.map((c) => c.label)).toEqual([
      'At least 8 characters',
      'An uppercase letter (A-Z)',
      'A lowercase letter (a-z)',
      'A number (0-9)',
    ]);
    expect(checks.every((c) => !c.met)).toBe(true);
  });

  it('ticks each requirement on its own', () => {
    expect(metById(checkPassword('abcdefgh', FALLBACK_POLICY))).toEqual({
      minLength: true,
      upper: false,
      lower: true,
      number: false,
    });
    expect(metById(checkPassword('A1', FALLBACK_POLICY))).toEqual({
      minLength: false,
      upper: true,
      lower: false,
      number: true,
    });
  });

  it('accepts a password that meets everything; special characters are not needed', () => {
    expect(checkPassword('Vivec2024', FALLBACK_POLICY).every((c) => c.met)).toBe(true);
  });

  it('counts only A-Z as uppercase, like Firebase', () => {
    expect(metById(checkPassword('éÉabcdef1', FALLBACK_POLICY))['upper']).toBe(false);
  });

  it('lists the maximum length only when it is exceeded', () => {
    const long = 'Aa1' + 'x'.repeat(4094);
    expect(checkPassword('Aa1xxxxx', FALLBACK_POLICY).some((c) => c.id === 'maxLength')).toBe(
      false,
    );
    expect(checkPassword(long, FALLBACK_POLICY).find((c) => c.id === 'maxLength')).toEqual({
      id: 'maxLength',
      label: 'At most 4096 characters',
      met: false,
    });
  });
});

describe('policyFromFirebase', () => {
  it('reads the console policy', () => {
    const policy = policyFromFirebase({
      minPasswordLength: 10,
      maxPasswordLength: 64,
      containsUppercaseLetter: true,
      containsNonAlphanumericCharacter: true,
    });
    expect(policy).toEqual({
      minLength: 10,
      maxLength: 64,
      upper: true,
      lower: false,
      number: false,
      special: true,
    });
    expect(checkPassword('abc', policy).map((c) => c.id)).toEqual([
      'minLength',
      'upper',
      'special',
    ]);
  });

  it("falls back to Firebase's minimum of 6 when no policy is set", () => {
    expect(policyFromFirebase({}).minLength).toBe(6);
  });
});

describe('missingRequirements', () => {
  it('names what is missing, in lower case', () => {
    expect(missingRequirements(checkPassword('abcdefgh', FALLBACK_POLICY))).toBe(
      'an uppercase letter (A-Z), a number (0-9)',
    );
    expect(missingRequirements(checkPassword('Vivec2024', FALLBACK_POLICY))).toBe('');
  });
});
