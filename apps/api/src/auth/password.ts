import { Algorithm, hash, verify } from '@node-rs/argon2';

/**
 * Argon2id parameters. These are the OWASP minimum recommendation: 19 MiB of
 * memory, two passes, one lane.
 *
 * The parameters are encoded into the digest itself, so raising them later
 * only affects new hashes. Existing ones stay verifiable, which means a cost
 * increase never needs a migration or a forced password reset.
 */
const OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * Hashing and verification of user passwords.
 *
 * The interface exists so the auth service depends on a capability rather
 * than on `@node-rs/argon2` directly, which keeps the algorithm swappable
 * and the service testable without native bindings.
 */
export interface PasswordHasher {
  /**
   * Hash a plaintext password for storage.
   *
   * @param plain The password exactly as the user submitted it.
   * @returns An encoded digest that embeds the algorithm and its parameters.
   */
  hash(plain: string): Promise<string>;

  /**
   * Check a plaintext password against a stored digest.
   *
   * @param digest The encoded digest from `users.password_hash`.
   * @param plain The password exactly as the user submitted it.
   * @returns True on a match. False on a mismatch, and also on a malformed
   *   digest: a corrupt row is not a valid login and must never throw here.
   */
  verify(digest: string, plain: string): Promise<boolean>;

  /**
   * Burn the same amount of time as a real verify, then discard the result.
   *
   * Call this when no user row was found. Returning early instead would make
   * an unknown address answer in about a millisecond while a real one takes
   * roughly fifty, and that gap is enough to enumerate valid accounts.
   *
   * @param plain The submitted password, hashed and thrown away.
   */
  verifyDummy(plain: string): Promise<void>;
}

class Argon2PasswordHasher implements PasswordHasher {
  /**
   * A digest of a value nobody can supply, computed lazily on first use and
   * cached. Generating it once at module load would slow every process start,
   * including tests that never touch a password.
   */
  private dummyDigest: Promise<string> | undefined;

  hash(plain: string): Promise<string> {
    return hash(plain, OPTIONS);
  }

  async verify(digest: string, plain: string): Promise<boolean> {
    try {
      return await verify(digest, plain, OPTIONS);
    } catch {
      // A malformed or truncated digest is a corrupt row, not a valid login.
      return false;
    }
  }

  async verifyDummy(plain: string): Promise<void> {
    this.dummyDigest ??= hash(
      'no-user-matched-this-login-attempt-placeholder',
      OPTIONS,
    );
    await this.verify(await this.dummyDigest, plain);
  }
}

/** The hasher used everywhere outside tests. */
export const passwordHasher: PasswordHasher = new Argon2PasswordHasher();
