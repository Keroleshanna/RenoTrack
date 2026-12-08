import { ApiError, ApiErrorKind } from '../../core/api/api-error';
import {
  GENERATED_PASSWORD_LENGTH,
  RandomFill,
  generateTemporaryPassword,
  staffAccountErrorKey,
} from './staff-passwords';

/**
 * The generator must always produce something the server's policy accepts (D117: 12+ characters,
 * upper, lower, digit, non-alphanumeric), and the error mapping must read status codes and field
 * keys — never the server's English `detail`.
 */
describe('Staff passwords', () => {
  function satisfiesPolicy(password: string): boolean {
    return (
      password.length >= 12 &&
      /[A-Z]/.test(password) &&
      /[a-z]/.test(password) &&
      /[0-9]/.test(password) &&
      /[^A-Za-z0-9]/.test(password)
    );
  }

  it('always satisfies the server policy', () => {
    for (let i = 0; i < 500; i++) {
      const password = generateTemporaryPassword();
      expect(password.length).toBe(GENERATED_PASSWORD_LENGTH);
      expect(satisfiesPolicy(password)).withContext(password).toBeTrue();
    }
  });

  it('satisfies the policy even from the most degenerate randomness', () => {
    const zeros: RandomFill = (buffer) => buffer.fill(0);
    expect(satisfiesPolicy(generateTemporaryPassword(zeros))).toBeTrue();
  });

  it('leaves out characters that are easily misread', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateTemporaryPassword()).not.toMatch(/[IlO01"'\\]/);
    }
  });

  it('does not repeat itself', () => {
    const seen = new Set(Array.from({ length: 200 }, () => generateTemporaryPassword()));
    expect(seen.size).toBe(200);
  });

  /** Rejection sampling must discard the biased top of the range rather than fold it in. */
  it('rejects random values from the biased top of the range', () => {
    const values = [0xffff_ffff, 5];
    let calls = 0;
    const fill: RandomFill = (buffer) => {
      buffer[0] = values[Math.min(calls++, values.length - 1)];
      return buffer;
    };
    generateTemporaryPassword(fill);
    // One draw per character, one per shuffle step, plus exactly one rejected draw: the first
    // value (2³²−1) lies above the largest multiple of the 24-letter alphabet and must be refused.
    expect(calls).toBe(GENERATED_PASSWORD_LENGTH + (GENERATED_PASSWORD_LENGTH - 1) + 1);
  });

  function error(
    kind: ApiErrorKind,
    status: number,
    fields: Record<string, string> = {},
    detail = 'Some English detail naming account 42',
  ): ApiError {
    return new ApiError(kind, status, { status, detail }, fields);
  }

  it('reads a wrong current password from its field key and code', () => {
    expect(
      staffAccountErrorKey(error('validation', 400, { currentPassword: 'PasswordMismatch' }), 'change'),
    ).toBe('wrongCurrent');
  });

  it('reads a policy refusal from any password field', () => {
    for (const field of ['temporaryPassword', 'newPassword', 'password']) {
      expect(
        staffAccountErrorKey(error('validation', 400, { [field]: 'PasswordTooShort' }), 'other'),
      ).toBe('policy');
    }
  });

  it('reads a refused email address', () => {
    expect(staffAccountErrorKey(error('validation', 400, { email: 'InvalidEmail' }), 'create')).toBe(
      'email',
    );
  });

  it('reads a conflict on create as a taken address, and elsewhere as a stale screen', () => {
    expect(staffAccountErrorKey(error('conflict', 409), 'create')).toBe('duplicate');
    expect(staffAccountErrorKey(error('conflict', 409), 'other')).toBe('stale');
    expect(staffAccountErrorKey(error('notFound', 404), 'other')).toBe('stale');
  });

  it('never depends on the server detail', () => {
    const a = error('conflict', 409, {}, 'The account is already inactive.');
    const b = error('conflict', 409, {}, 'Only Inspector accounts can be managed here.');
    expect(staffAccountErrorKey(a, 'other')).toBe(staffAccountErrorKey(b, 'other'));
  });

  it('falls back for anything else', () => {
    expect(staffAccountErrorKey(error('forbidden', 403), 'other')).toBe('forbidden');
    expect(staffAccountErrorKey(error('server', 500), 'other')).toBe('generic');
    expect(staffAccountErrorKey(new Error('boom'), 'other')).toBe('generic');
  });
});
