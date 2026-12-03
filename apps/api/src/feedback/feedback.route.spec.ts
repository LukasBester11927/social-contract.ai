import { eq, inArray, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { setCaptchaVerifier } from '../captcha/captcha';
import { signAccessToken } from '../auth/tokens.service';
import { resetEnv } from '../config/env';
import { closeDatabase, db, pingDatabase } from '../db/client';
import {
  citizenFeedback,
  citizenFeedbackRating,
  country,
  municipality,
  municipalityType,
  province,
  userMunicipalityAccess,
  users,
} from '../db/schema';
import { setMailer, type MailMessage } from '../mail/mailer';
import { closeTestServer, testServer } from '../test-server';

let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

const sent: MailMessage[] = [];
let failNextSend = false;

setMailer({
  async send(message) {
    if (failNextSend) {
      failNextSend = false;
      throw new Error('relay down');
    }
    sent.push(message);
  },
});

const app = createApp();
const server = await testServer(app);

afterAll(() => closeTestServer(server));

const URL = '/api/municipalities/FB1/feedback';

const RATINGS = {
  infrastructure_condition: 2,
  cleanliness: 3,
  water_reliability: 4,
  electricity_reliability: 1,
};

const VALID = {
  neighbourhood: 'Khayelitsha',
  occupation: 'Nurse',
  ratings: RATINGS,
  message:
    'The potholes between the station and the clinic have been there for months.',
};

/**
 * Two published municipalities, so a test can show submissions to one never
 * land on the other, and one unpublished.
 */
async function seedMunicipalities(): Promise<void> {
  const [za] = await db
    .insert(country)
    .values({ isoCode: 'ZA', name: 'South Africa', slug: 'south-africa' })
    .returning({ id: country.id });

  const [wc] = await db
    .insert(province)
    .values({
      countryId: za.id,
      code: 'ZA-WC',
      abbreviation: 'WC',
      name: 'Western Cape (test)',
      slug: 'western-cape-test',
    })
    .returning({ id: province.id });

  const [local] = await db
    .insert(municipalityType)
    .values({
      code: 'local-test',
      name: 'Local (test)',
      shortLabel: 'Local',
      categoryLetter: 'B',
    })
    .returning({ id: municipalityType.id });

  await db.insert(municipality).values([
    {
      demarcationCode: 'FB1',
      name: 'Feedback Test Municipality',
      slug: 'fb1-test',
      provinceId: wc.id,
      municipalityTypeId: local.id,
      isPublished: true,
    },
    {
      demarcationCode: 'FB3',
      name: 'Second Feedback Municipality',
      slug: 'fb3-test',
      provinceId: wc.id,
      municipalityTypeId: local.id,
      isPublished: true,
    },
    {
      demarcationCode: 'FB2',
      name: 'Unpublished Test Municipality',
      slug: 'fb2-test',
      provinceId: wc.id,
      municipalityTypeId: local.id,
      isPublished: false,
    },
  ]);
}

/**
 * An account and a bearer token for it, written straight to the table.
 *
 * Nothing here is about signing in, so there is no reason to go through the
 * register, verify and log-in dance `profile.route.spec.ts` needs.
 *
 * @param codes The municipalities the account is assigned. Every seeded one
 *   by default, so a test about something else is not refused at the gate.
 */
async function bearerFor(
  email: string,
  verified = true,
  codes: readonly string[] = ['FB1', 'FB2', 'FB3'],
): Promise<string> {
  const [row] = await db
    .insert(users)
    .values({
      email,
      passwordHash: 'not-a-real-hash',
      displayName: 'Thandi <b>Mokoena</b>',
      emailVerifiedAt: verified ? new Date() : null,
    })
    .returning();

  const assigned = await db
    .select({ id: municipality.id })
    .from(municipality)
    .where(inArray(municipality.demarcationCode, [...codes]));

  if (assigned.length > 0) {
    await db
      .insert(userMunicipalityAccess)
      .values(assigned.map(({ id }) => ({ userId: row.id, municipalityId: id })));
  }

  return `Bearer ${await signAccessToken(row)}`;
}

const clearFixtures = () =>
  db.execute(
    sql`truncate table municipality, province, country, municipality_type, users cascade`,
  );

describe.skipIf(!reachable)('POST /api/municipalities/:code/feedback', () => {
  let bearer: string;

  beforeAll(async () => {
    await clearFixtures();
    await seedMunicipalities();
    bearer = await bearerFor('citizen@example.test');
  });

  afterEach(async () => {
    await db.delete(citizenFeedback);
    sent.length = 0;
    failNextSend = false;
    setCaptchaVerifier(undefined);
  });

  afterAll(async () => {
    await clearFixtures();
    await closeDatabase();
  });

  it('refuses an anonymous caller', async () => {
    const res = await request(server).post(URL).send(VALID);

    expect(res.status).toBe(401);
  });

  it('refuses an account that has not confirmed its address', async () => {
    const unverified = await bearerFor('unverified@example.test', false);

    const res = await request(server)
      .post(URL)
      .set('Authorization', unverified)
      .send(VALID);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('refuses a submission whose captcha does not pass, and stores nothing', async () => {
    setCaptchaVerifier({ verify: async () => false });

    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send({ ...VALID, captchaToken: 'spent' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CAPTCHA_FAILED');
    expect(await db.select().from(citizenFeedback)).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it('spends no captcha check on a caller without a session', async () => {
    const verify = vi.fn(async () => true);
    setCaptchaVerifier({ verify });

    const res = await request(server)
      .post(URL)
      .send({ ...VALID, captchaToken: 'good' });

    expect(res.status).toBe(401);
    expect(verify).not.toHaveBeenCalled();
  });

  /**
   * The form only ever posts the dashboard's own municipality, but the code
   * is in the path and anybody can edit a path.
   */
  it('refuses a municipality the account has not been assigned, before the captcha', async () => {
    const elsewhere = await bearerFor('elsewhere@example.test', true, ['FB3']);
    const verify = vi.fn(async () => true);
    setCaptchaVerifier({ verify });

    const res = await request(server)
      .post(URL)
      .set('Authorization', elsewhere)
      .send({ ...VALID, captchaToken: 'good' });

    expect(res.status).toBe(403);
    expect(verify).not.toHaveBeenCalled();
    expect(await db.select().from(citizenFeedback)).toEqual([]);
  });

  it('stores the feedback and forwards it with the author as Reply-To', async () => {
    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send(VALID);

    expect(res.status).toBe(201);
    expect(res.body.id).toEqual(expect.any(String));

    const [row] = await db
      .select()
      .from(citizenFeedback)
      .where(eq(citizenFeedback.id, res.body.id));
    expect(row.neighbourhood).toBe('Khayelitsha');
    expect(row.occupation).toBe('Nurse');
    expect(row.message).toBe(VALID.message);
    expect(row.emailedAt).not.toBeNull();

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('feedback@example.test');
    expect(sent[0].replyTo).toBe('citizen@example.test');
    expect(sent[0].subject).toBe(
      'Citizen feedback for Feedback Test Municipality: Khayelitsha',
    );
    expect(sent[0].body).toContain('Occupation: Nurse');
    expect(sent[0].body).toContain(
      'How reliable is the water supply in your neighbourhood? Mostly reliable',
    );
    expect(sent[0].body).toContain(
      'How would you rate the cleanliness of your neighbourhood and public spaces? Fair',
    );
    expect(sent[0].body).toContain(VALID.message);
  });

  it('stores one rating per question, against the municipality posted to', async () => {
    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send(VALID);

    const rows = await db
      .select({
        code: municipality.demarcationCode,
        questionKey: citizenFeedbackRating.questionKey,
        rating: citizenFeedbackRating.rating,
      })
      .from(citizenFeedbackRating)
      .innerJoin(
        citizenFeedback,
        eq(citizenFeedback.id, citizenFeedbackRating.citizenFeedbackId),
      )
      .innerJoin(municipality, eq(municipality.id, citizenFeedback.municipalityId))
      .where(eq(citizenFeedback.id, res.body.id));

    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((r) => r.code))).toEqual(new Set(['FB1']));
    expect(Object.fromEntries(rows.map((r) => [r.questionKey, r.rating]))).toEqual(
      RATINGS,
    );
  });

  it('keeps submissions to two municipalities apart', async () => {
    await request(server).post(URL).set('Authorization', bearer).send(VALID);
    await request(server)
      .post('/api/municipalities/fb3/feedback')
      .set('Authorization', bearer)
      .send({ ...VALID, neighbourhood: 'Sea Point' });

    const rows = await db
      .select({
        code: municipality.demarcationCode,
        neighbourhood: citizenFeedback.neighbourhood,
      })
      .from(citizenFeedback)
      .innerJoin(municipality, eq(municipality.id, citizenFeedback.municipalityId))
      .orderBy(municipality.demarcationCode);

    expect(rows).toEqual([
      { code: 'FB1', neighbourhood: 'Khayelitsha' },
      { code: 'FB3', neighbourhood: 'Sea Point' },
    ]);
  });

  it('stores a blank comment as null', async () => {
    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send({ ...VALID, message: '   ' });

    expect(res.status).toBe(201);
    const [row] = await db
      .select({ message: citizenFeedback.message })
      .from(citizenFeedback)
      .where(eq(citizenFeedback.id, res.body.id));
    expect(row.message).toBeNull();
    expect(sent[0].body).toContain('No comment left.');
  });

  it('accepts both ends of the scale', async () => {
    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send({
        ...VALID,
        ratings: { ...RATINGS, cleanliness: 1, water_reliability: 5 },
      });

    expect(res.status).toBe(201);
  });

  it.each([
    ['a missing rating', { ...RATINGS, cleanliness: undefined }],
    // 6 to 10 still pass the column's check, which is wide for the retired
    // questions, so this one is the schema's to refuse.
    ['a rating above the scale', { ...RATINGS, cleanliness: 6 }],
    ['a rating below the scale', { ...RATINGS, cleanliness: 0 }],
    ['a fractional rating', { ...RATINGS, cleanliness: 3.5 }],
    ['a question that does not exist', { ...RATINGS, parking: 5 }],
    ['a retired question', { ...RATINGS, safety: 5 }],
  ])('rejects %s', async (_label, ratings) => {
    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send({ ...VALID, ratings });

    expect(res.status).toBe(422);
    expect(await db.select().from(citizenFeedback)).toHaveLength(0);
  });

  it('requires a neighbourhood and an occupation', async () => {
    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send({ ratings: RATINGS });

    expect(res.status).toBe(422);
    expect(res.body.error.details.neighbourhood).toBeDefined();
    expect(res.body.error.details.occupation).toBeDefined();
  });

  it('escapes what the author wrote in the HTML part', async () => {
    await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send({
        ...VALID,
        occupation: '<script>x</script>',
        message: '<img src=x onerror=alert(1)>\nsecond line',
      });

    const html = sent[0].html ?? '';
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;<br>second line');
    expect(html).not.toContain('<script>');
    // The display name is the author's own text too.
    expect(html).not.toContain('<b>Mokoena</b>');
  });

  it('folds line breaks out of the neighbourhood before it reaches a header', async () => {
    await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send({ ...VALID, neighbourhood: 'Langa\r\nBcc: someone@example.test' });

    expect(sent[0].subject).toBe(
      'Citizen feedback for Feedback Test Municipality: Langa Bcc: someone@example.test',
    );
  });

  it('still answers 201 when the mail fails, and leaves emailed_at null', async () => {
    failNextSend = true;

    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send(VALID);

    expect(res.status).toBe(201);
    const [row] = await db
      .select({ emailedAt: citizenFeedback.emailedAt })
      .from(citizenFeedback)
      .where(eq(citizenFeedback.id, res.body.id));
    expect(row.emailedAt).toBeNull();
  });

  it('stores without mailing when no address is configured', async () => {
    const configured = process.env.CITIZEN_FEEDBACK_EMAIL;
    delete process.env.CITIZEN_FEEDBACK_EMAIL;
    resetEnv();

    try {
      const res = await request(server)
        .post(URL)
        .set('Authorization', bearer)
        .send(VALID);

      expect(res.status).toBe(201);
      expect(sent).toHaveLength(0);
    } finally {
      process.env.CITIZEN_FEEDBACK_EMAIL = configured;
      resetEnv();
    }
  });

  it('answers 404 for a municipality that is not published', async () => {
    const res = await request(server)
      .post('/api/municipalities/FB2/feedback')
      .set('Authorization', bearer)
      .send(VALID);

    expect(res.status).toBe(404);
    expect(sent).toHaveLength(0);
  });

  it('stops an account after ten in an hour', async () => {
    // Written straight to the table, 40 minutes back: posting them would trip
    // the half-hour repeat rule on the second, and this is about the other one.
    await backdate(10, 40);

    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send(VALID);

    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBe('3600');
  });

  it('refuses a second submission about the same municipality within half an hour', async () => {
    const first = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send(VALID);
    expect(first.status).toBe(201);

    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send(VALID);

    expect(res.status).toBe(429);
    expect(res.body.error.message).toContain('30 minutes');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(1790);
    expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(1800);
    expect(await db.select().from(citizenFeedback)).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it('leaves other municipalities open during the half hour', async () => {
    await request(server).post(URL).set('Authorization', bearer).send(VALID);

    const res = await request(server)
      .post('/api/municipalities/FB3/feedback')
      .set('Authorization', bearer)
      .send(VALID);

    expect(res.status).toBe(201);
  });

  it('takes feedback about the same municipality again once half an hour has passed', async () => {
    await backdate(1, 31);

    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send(VALID);

    expect(res.status).toBe(201);
  });

  it('counts the half hour from the most recent submission', async () => {
    await backdate(1, 50);
    await backdate(1, 20);

    const res = await request(server)
      .post(URL)
      .set('Authorization', bearer)
      .send(VALID);

    expect(res.status).toBe(429);
    expect(res.body.error.message).toContain('10 minutes');
  });
});

/**
 * Feedback about FB1 from the main test account, written `minutesAgo` back.
 *
 * Straight to the table because the API stamps `created_at` itself, and the
 * time rules can only be tested against rows it did not write just now.
 */
async function backdate(rows: number, minutesAgo: number): Promise<void> {
  const [author] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, 'citizen@example.test'));
  const [place] = await db
    .select({ id: municipality.id })
    .from(municipality)
    .where(eq(municipality.demarcationCode, 'FB1'));

  await db.insert(citizenFeedback).values(
    Array.from({ length: rows }, () => ({
      municipalityId: place.id,
      userId: author.id,
      neighbourhood: 'Khayelitsha',
      occupation: 'Nurse',
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
    })),
  );
}
