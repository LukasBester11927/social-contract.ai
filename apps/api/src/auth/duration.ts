/** Multipliers for each supported unit suffix, in seconds. */
const UNITS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86_400,
  w: 604_800,
};

/**
 * Parse a `15m` / `30d` style duration, as used by `JWT_ACCESS_TTL` and
 * `JWT_REFRESH_TTL`, into a number of seconds.
 *
 * jose accepts these strings directly when signing, but the API also needs a
 * number: `expiresIn` in the login response and `maxAge` on the cookie. Rather
 * than configure the same duration twice and let the two drift, parse the one
 * value we already have.
 *
 * @param value A whole number followed by one of `s`, `m`, `h`, `d` or `w`.
 *   Case-insensitive; surrounding whitespace is ignored.
 * @returns The duration in seconds.
 * @throws Error When the string does not match that shape. Configuration
 *   errors should stop the process at boot, not surface as a bad cookie later.
 */
export function durationToSeconds(value: string): number {
  const { amount, unit } = parseDuration(value);

  return amount * UNITS[unit];
}

/** What each unit suffix is called in a sentence, singular first. */
const UNIT_WORDS: Record<string, [string, string]> = {
  s: ['second', 'seconds'],
  m: ['minute', 'minutes'],
  h: ['hour', 'hours'],
  d: ['day', 'days'],
  w: ['week', 'weeks'],
};

/**
 * Spell a `24h` style duration out for a person to read, as "24 hours".
 *
 * The emails used to print the configured string as it stood, which told an
 * invitee their link was "good for 7d". The unit is kept as configured rather
 * than normalised, so `48h` reads "48 hours" and not "2 days".
 *
 * @param value The same shape {@link durationToSeconds} takes.
 * @throws Error When the string does not match that shape.
 */
export function durationInWords(value: string): string {
  const { amount, unit } = parseDuration(value);
  const [one, many] = UNIT_WORDS[unit];

  return `${amount} ${amount === 1 ? one : many}`;
}

/** The one reading of a duration string, shared so the two above cannot disagree. */
function parseDuration(value: string): { amount: number; unit: string } {
  const match = /^(\d+)\s*(s|m|h|d|w)$/i.exec(value.trim());

  if (!match) {
    throw new Error(
      `Invalid duration "${value}". Expected a number followed by s, m, h, d or w, for example "15m".`,
    );
  }

  return { amount: Number(match[1]), unit: match[2].toLowerCase() };
}
