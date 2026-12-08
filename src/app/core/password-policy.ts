/**
 * The password requirements for new accounts, and the live checklist on "Create account".
 *
 * The real policy is set in the Firebase console (Authentication > Settings > Password
 * policy) and enforced by Firebase when an account is created. The app reads it with the
 * SDK's validatePassword() (see AuthBackend.passwordPolicy) so the checklist always shows
 * what the console asks for. FALLBACK_POLICY is used when it can't be read (e.g. offline).
 * Existing accounts keep signing in with older passwords: the policy only applies to new
 * passwords.
 */

export interface PasswordPolicy {
  minLength: number;
  maxLength: number;
  upper: boolean;
  lower: boolean;
  number: boolean;
  special: boolean;
}

/** The policy set in the console: 8-4096 characters, upper and lower case, a number. */
export const FALLBACK_POLICY: PasswordPolicy = {
  minLength: 8,
  maxLength: 4096,
  upper: true,
  lower: true,
  number: true,
  special: false,
};

/** Firebase's shortest allowed password when no policy is set. */
const FIREBASE_MIN_LENGTH = 6;

/** The `customStrengthOptions` of the SDK's PasswordPolicy (same field names). */
export interface FirebaseStrengthOptions {
  minPasswordLength?: number;
  maxPasswordLength?: number;
  containsLowercaseLetter?: boolean;
  containsUppercaseLetter?: boolean;
  containsNumericCharacter?: boolean;
  containsNonAlphanumericCharacter?: boolean;
}

export function policyFromFirebase(options: FirebaseStrengthOptions): PasswordPolicy {
  return {
    minLength: options.minPasswordLength ?? FIREBASE_MIN_LENGTH,
    maxLength: options.maxPasswordLength ?? FALLBACK_POLICY.maxLength,
    upper: options.containsUppercaseLetter ?? false,
    lower: options.containsLowercaseLetter ?? false,
    number: options.containsNumericCharacter ?? false,
    special: options.containsNonAlphanumericCharacter ?? false,
  };
}

export type PasswordCheckId = 'minLength' | 'maxLength' | 'upper' | 'lower' | 'number' | 'special';

export interface PasswordCheck {
  id: PasswordCheckId;
  /** As shown in the checklist, e.g. "An uppercase letter". */
  label: string;
  met: boolean;
}

/**
 * One line per requirement of the policy, in a fixed order. The maximum length is only
 * listed once it is exceeded (nobody needs to be told about 4096 characters).
 */
export function checkPassword(password: string, policy: PasswordPolicy): PasswordCheck[] {
  const checks: PasswordCheck[] = [
    {
      id: 'minLength',
      label: `At least ${policy.minLength} characters`,
      met: password.length >= policy.minLength,
    },
  ];
  if (password.length > policy.maxLength) {
    checks.push({ id: 'maxLength', label: `At most ${policy.maxLength} characters`, met: false });
  }
  // Same character tests as Firebase's validatePassword: plain A-Z, a-z and 0-9 only,
  // so an accented letter such as "É" doesn't count as uppercase there or here.
  if (policy.upper) {
    checks.push({ id: 'upper', label: 'An uppercase letter (A-Z)', met: /[A-Z]/.test(password) });
  }
  if (policy.lower) {
    checks.push({ id: 'lower', label: 'A lowercase letter (a-z)', met: /[a-z]/.test(password) });
  }
  if (policy.number) {
    checks.push({ id: 'number', label: 'A number (0-9)', met: /[0-9]/.test(password) });
  }
  if (policy.special) {
    checks.push({
      id: 'special',
      label: 'A special character',
      met: /[^A-Za-z0-9]/.test(password),
    });
  }
  return checks;
}

/** "an uppercase letter, a number", for messages; empty when everything is met. */
export function missingRequirements(checks: PasswordCheck[]): string {
  return checks
    .filter((c) => !c.met)
    .map((c) => c.label.charAt(0).toLowerCase() + c.label.slice(1))
    .join(', ');
}
