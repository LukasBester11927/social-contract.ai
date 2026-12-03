import { describe, expect, it } from 'vitest';
import { feedbackEmail } from './feedback-email';
import { emailTimestamp } from './layout';

const feedback = {
  id: '6f1c2a40-0000-4000-8000-000000000000',
  municipality: { code: 'KZN225', name: 'Msunduzi' },
  author: { email: 'thandi@example.test', displayName: 'Thandi' },
  neighbourhood: 'Scottsville',
  occupation: 'Teacher',
  ratings: [{ prompt: 'Water supply', answer: 'Mostly reliable' }],
  message: null,
  // 08:14 UTC, which is 10:14 in Pietermaritzburg.
  createdAt: new Date('2026-10-02T08:14:03.123Z'),
};

describe('emailTimestamp', () => {
  it('reads in South African time, whatever zone the server runs in', () => {
    expect(emailTimestamp(feedback.createdAt)).toBe('2 October 2026 at 10:14 SAST');
  });
});

describe('feedbackEmail', () => {
  const message = feedbackEmail('team@example.test', feedback);

  it('dates the submission for a person rather than for a parser', () => {
    expect(message.body).toContain('Received: 2 October 2026 at 10:14 SAST');
    expect(message.html).toContain('2 October 2026 at 10:14 SAST');
    expect(message.body).not.toContain('2026-10-02');
    expect(message.html).not.toContain('2026-10-02');
  });
});
