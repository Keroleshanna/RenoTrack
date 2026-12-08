import { ApiError } from '../../core/api/api-error';

/**
 * Temporary passwords and password refusals (D117).
 *
 * **The policy itself lives on the server** — 12 characters minimum, upper, lower, digit and a
 * non-alphanumeric — and this module does not re-check it (CLAUDE.md §23: a screen never
 * re-implements a rule to pre-empt a refusal). It only *generates* passwords that satisfy it, so an
 * Admin is not left inventing one, and reads the server's refusal codes back into dictionary keys.
 */

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
/** Symbols that survive being read aloud or typed from a note — no quotes, no backslash. */
const SYMBOLS = '#%+-=?@_!';
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;

/** Long enough to clear the 12-character minimum with margin. */
export const GENERATED_PASSWORD_LENGTH = 16;

/** The randomness source, injectable for tests. Production uses the Web Crypto API. */
export type RandomFill = (buffer: Uint32Array) => Uint32Array;

const cryptoFill: RandomFill = (buffer) => crypto.getRandomValues(buffer);

/**
 * A temporary password with at least one character of each required class, from a CSPRNG.
 *
 * Look-alikes (`I`, `l`, `O`, `0`, `1`) are left out because the Admin passes this on to a person,
 * often by reading it out. Uniform selection uses rejection sampling, so no character is favoured
 * by the modulo.
 */
export function generateTemporaryPassword(fill: RandomFill = cryptoFill): string {
  const chars = [pick(UPPER, fill), pick(LOWER, fill), pick(DIGITS, fill), pick(SYMBOLS, fill)];
  while (chars.length < GENERATED_PASSWORD_LENGTH) {
    chars.push(pick(ALL, fill));
  }

  // Fisher–Yates, so the four guaranteed classes are not always in the first four positions.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = uniform(i + 1, fill);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function pick(alphabet: string, fill: RandomFill): string {
  return alphabet[uniform(alphabet.length, fill)];
}

function uniform(bound: number, fill: RandomFill): number {
  const limit = Math.floor(0x1_0000_0000 / bound) * bound;
  const buffer = new Uint32Array(1);
  for (;;) {
    fill(buffer);
    if (buffer[0] < limit) {
      return buffer[0] % bound;
    }
  }
}

/** Which message a refused account write shows. Keys of `t().users.errors`. */
export type StaffAccountErrorKey =
  | 'policy'
  | 'wrongCurrent'
  | 'email'
  | 'duplicate'
  | 'stale'
  | 'forbidden'
  | 'generic';

/**
 * Maps a refusal onto a message, by status code and field key — **never by `detail`**, which is
 * English text written for an API caller (CLAUDE.md §23).
 *
 * - 400 keyed `currentPassword` with `PasswordMismatch` → the current password was wrong.
 * - 400 keyed by a password field → the policy refused the new password.
 * - 400 keyed `email` → the address was refused.
 * - 409 on create → the address is taken (the only conflict creation has).
 * - 409 or 404 elsewhere → the account moved on since it was read; the screen re-reads.
 */
export function staffAccountErrorKey(
  error: unknown,
  operation: 'create' | 'change' | 'other',
): StaffAccountErrorKey {
  if (!(error instanceof ApiError)) {
    return 'generic';
  }

  switch (error.kind) {
    case 'validation': {
      const fields = error.fieldErrors;
      if (fields['currentPassword'] === 'PasswordMismatch') {
        return 'wrongCurrent';
      }
      if (fields['temporaryPassword'] || fields['newPassword'] || fields['password']) {
        return 'policy';
      }
      if (fields['email']) {
        return 'email';
      }
      return 'generic';
    }
    case 'conflict':
      return operation === 'create' ? 'duplicate' : 'stale';
    case 'notFound':
      return 'stale';
    case 'forbidden':
      return 'forbidden';
    default:
      return 'generic';
  }
}
