/** How full the meter is drawn, and what it is called. */
export interface StrengthReading {
  readonly level: 'weak' | 'fair' | 'good' | 'strong';
  readonly label: string;
  /** 0 to 1, the fraction of the bar to fill. */
  readonly fill: number;
}

/**
 * The shortest password the API will accept. Mirrors `password` in
 * `apps/api/src/auth/auth.schemas.ts`; anything below it is rejected on
 * submit, so the meter must not call it anything but weak.
 */
const MIN_LENGTH = 12;

/** Six characters past the minimum, where length starts buying real entropy. */
const ROOMY_LENGTH = MIN_LENGTH + 6;

const CLASSES = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/];

function characterClasses(password: string): number {
  return CLASSES.filter((pattern) => pattern.test(password)).length;
}

/**
 * Rate a password for the meter under the registration field.
 *
 * Weighted towards length, with variety as the tie-breaker, because that is
 * what the API actually enforces. NIST SP 800-63B advises against composition
 * rules, and the server follows it: the only hard rule is twelve characters.
 * A meter that demanded a symbol would be asking for something nobody checks,
 * and one that called `Passw0rd!` strong would be promising something the
 * server never verified.
 *
 * @param password The raw field value.
 * @returns A reading for an empty box too, so the meter has something to draw
 *   before anyone types: zero fill, labelled weak.
 */
export function passwordStrength(password: string): StrengthReading {
  if (password.length === 0) {
    return { level: 'weak', label: 'Weak', fill: 0 };
  }

  if (password.length < MIN_LENGTH) {
    // Under the minimum nothing else about it matters: it cannot be submitted.
    // The bar still creeps forward so there is feedback while typing.
    return {
      level: 'weak',
      label: 'Weak',
      fill: (password.length / MIN_LENGTH) * 0.3,
    };
  }

  const roomy = password.length >= ROOMY_LENGTH;
  const varied = characterClasses(password) >= 3;

  if (roomy && varied) {
    return { level: 'strong', label: 'Strong', fill: 1 };
  }

  if (roomy || varied) {
    return { level: 'good', label: 'Good', fill: 0.7 };
  }

  return { level: 'fair', label: 'Fair', fill: 0.45 };
}
