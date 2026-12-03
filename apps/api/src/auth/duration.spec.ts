import { describe, expect, it } from 'vitest';
import { durationInWords, durationToSeconds } from './duration';

describe('durationToSeconds', () => {
  it('parses the values the env defaults use', () => {
    expect(durationToSeconds('15m')).toBe(900);
    expect(durationToSeconds('30d')).toBe(2_592_000);
  });

  it('handles every supported unit', () => {
    expect(durationToSeconds('45s')).toBe(45);
    expect(durationToSeconds('2h')).toBe(7200);
    expect(durationToSeconds('1w')).toBe(604_800);
  });

  it('is case insensitive and tolerates a space', () => {
    expect(durationToSeconds('15M')).toBe(900);
    expect(durationToSeconds(' 15 m ')).toBe(900);
  });

  it.each(['15', 'm', '15 minutes', '-5m', '1.5h', ''])(
    'rejects %o rather than guessing',
    (value) => {
      expect(() => durationToSeconds(value)).toThrow(/Invalid duration/);
    },
  );
});

describe('durationInWords', () => {
  it('spells out the values the email links use', () => {
    expect(durationInWords('24h')).toBe('24 hours');
    expect(durationInWords('7d')).toBe('7 days');
    expect(durationInWords('1h')).toBe('1 hour');
  });

  it('keeps the unit it was given rather than converting it', () => {
    expect(durationInWords('48h')).toBe('48 hours');
    expect(durationInWords(' 1 W ')).toBe('1 week');
  });

  it('rejects what durationToSeconds rejects', () => {
    expect(() => durationInWords('1.5h')).toThrow(/Invalid duration/);
  });
});
