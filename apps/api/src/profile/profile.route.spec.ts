import { sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { closeTestServer, testServer } from '../test-server';
import { registerSchema } from '../auth/auth.schemas';
import * as authService from '../auth/auth.service';
import { sendVerificationLink } from '../auth/email-verification.service';
import { closeDatabase, db, pingDatabase } from '../db/client';
import { setMailer, type MailMessage } from '../mail/mailer';

let reachable = false;
try {
  await pingDatabase();
  reachable = true;
} catch {
  reachable = false;
}

// Registration mails a verification link. Nothing here reads it, but the
// messages are collected rather than dropped so a mailer that starts throwing
// shows up as a failure here instead of silently.
const sent: MailMessage[] = [];

setMailer({
  async send(message) {
    sent.push(message);
  },
});

const app = createApp();
const server = await testServer(app);

afterAll(() => closeTestServer(server));

const PREFIX = '/api';

const ANSWERS = {
  audience: 'business',
  industry: 'Mining & Resources',
  primaryRole: 'Analyst / Researcher',
  dataUse: 'Investment decisions',
  discoverySource: 'Word of mouth',
};

const PASSWORD = 'a-sufficiently-long-password';

/**
 * Register, and hand back the unconfirmed session that creates.
 *
 * Through the service rather than `POST /auth/register`: that route is
 * commented out, see `routes/auth.route.ts`. The mail is sent here because
 * `signUpVerified` below reads the link out of it, exactly as the route made
 * sure it was sent.
 */
async function signUp(email = 'profile@example.com') {
  const result = await authService.register(
    registerSchema.parse({ email, password: PASSWORD }),
    {},
  );

  await sendVerificationLink(result.user);

  return {
    bearer: `Bearer ${result.accessToken}`,
    body: {
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      user: result.user,
    },
  };
}

/**
 * Register, click the emailed link, and sign in again for a token that says
 * so.
 *
 * The profile routes sit behind `requireVerified`, and the token minted at
 * registration carries `ver: false`. Verifying alone is not enough: the claim
 * is only re-read when a new token is signed, which is what the second login
 * here stands in for. In the app it is the refresh that `confirmEmail`
 * triggers.
 */
async function signUpVerified(email = 'profile@example.com') {
  const registered = await signUp(email);

  const link = sent.at(-1)?.body ?? '';
  const token = link.match(/token=([a-f0-9]+)/)?.[1];
  await request(server).post(`${PREFIX}/auth/verify-email`).send({ token });

  const login = await request(server)
    .post(`${PREFIX}/auth/login`)
    .send({ email, password: PASSWORD });

  return { bearer: `Bearer ${login.body.accessToken}`, body: registered.body };
}

describe.skipIf(!reachable)('profile routes', () => {
  beforeAll(async () => {
    await db.execute(sql`truncate table users, auth_login_attempt, audit_log cascade`);
  });

  afterEach(async () => {
    await db.execute(sql`truncate table users, auth_login_attempt, audit_log cascade`);
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('reports a new account as not onboarded', async () => {
    const { bearer, body } = await signUpVerified();

    expect(body.user.onboardingCompletedAt).toBeNull();
    expect(sent.at(-1)?.subject).toBe('Verify your email address');

    const res = await request(server)
      .get(`${PREFIX}/profile/me`)
      .set('Authorization', bearer);

    // 200 with null, not 404: the question was asked correctly.
    expect(res.status).toBe(200);
    expect(res.body).toBeNull();
  });

  it('saves the answers and returns them', async () => {
    const { bearer } = await signUpVerified();

    const res = await request(server)
      .put(`${PREFIX}/profile/me`)
      .set('Authorization', bearer)
      .send(ANSWERS);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject(ANSWERS);
    expect(res.body.completedAt).toBeTruthy();
  });

  it('shows up on the session payload, which is what the route guard reads', async () => {
    const { bearer } = await signUpVerified();
    await request(server)
      .put(`${PREFIX}/profile/me`)
      .set('Authorization', bearer)
      .send(ANSWERS);

    const me = await request(server)
      .get(`${PREFIX}/auth/me`)
      .set('Authorization', bearer);
    expect(me.body.onboardingCompletedAt).not.toBeNull();

    // And on login, so a returning visitor is not sent through it again.
    const login = await request(server)
      .post(`${PREFIX}/auth/login`)
      .send({ email: 'profile@example.com', password: 'a-sufficiently-long-password' });

    expect(login.body.user.onboardingCompletedAt).not.toBeNull();
  });

  it('replaces the answers without moving completedAt', async () => {
    const { bearer } = await signUpVerified();
    const first = await request(server)
      .put(`${PREFIX}/profile/me`)
      .set('Authorization', bearer)
      .send(ANSWERS);

    const second = await request(server)
      .put(`${PREFIX}/profile/me`)
      .set('Authorization', bearer)
      .send({ ...ANSWERS, audience: 'citizen', dataUse: 'Personal interest' });

    expect(second.status).toBe(200);
    expect(second.body.audience).toBe('citizen');
    // Editing an answer later is not finishing onboarding again.
    expect(second.body.completedAt).toBe(first.body.completedAt);
  });

  it('refuses an option that is not on the list', async () => {
    const { bearer } = await signUpVerified();

    const res = await request(server)
      .put(`${PREFIX}/profile/me`)
      .set('Authorization', bearer)
      .send({ ...ANSWERS, industry: 'Something Invented' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.industry).toBeDefined();
  });

  it('refuses a partial form', async () => {
    const { bearer } = await signUpVerified();
    const { discoverySource, ...missingOne } = ANSWERS;

    const res = await request(server)
      .put(`${PREFIX}/profile/me`)
      .set('Authorization', bearer)
      .send(missingOne);

    expect(discoverySource).toBeTruthy();
    expect(res.status).toBe(422);
  });

  it.each([
    ['GET', `${PREFIX}/profile/me`],
    ['PUT', `${PREFIX}/profile/me`],
  ])('403s on %s while the address is unconfirmed', async (method, path) => {
    // The onboarding form is private, and registration hands out a working
    // token before anybody has clicked anything.
    const { bearer } = await signUp();

    const res =
      method === 'GET'
        ? await request(server).get(path).set('Authorization', bearer)
        : await request(server).put(path).set('Authorization', bearer).send(ANSWERS);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it.each([
    ['GET', `${PREFIX}/profile/me`],
    ['PUT', `${PREFIX}/profile/me`],
  ])('401s on %s without a token', async (method, path) => {
    const res =
      method === 'GET'
        ? await request(server).get(path)
        : await request(server).put(path).send(ANSWERS);

    expect(res.status).toBe(401);
  });

  it('lists the municipality dashboards for a verified caller', async () => {
    const { bearer } = await signUpVerified();

    const res = await request(app)
      .get(`${PREFIX}/profile/municipalities`)
      .set('Authorization', bearer);

    // The register belongs to other suites, so this asserts the shape rather
    // than the contents: what matters here is that the route is reachable,
    // private, and answers with the switcher's envelope.
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body).toHaveProperty('period');
    expect(res.headers['cache-control']).toBe('private, no-cache');
  });

  /**
   * The rail and the picker are one route with two shapes, so the thing worth
   * asserting here is that the shape follows what was asked rather than a
   * default. The register belongs to other suites, hence the metadata rather
   * than the rows.
   */
  it('pages the dashboard list only when the caller asks it to', async () => {
    const { bearer } = await signUpVerified();

    const whole = await request(app)
      .get(`${PREFIX}/profile/municipalities`)
      .set('Authorization', bearer);
    const paged = await request(app)
      .get(`${PREFIX}/profile/municipalities?sort=rank&page=1&pageSize=5`)
      .set('Authorization', bearer);

    expect(whole.body.meta.pageSize).toBeGreaterThanOrEqual(1000);
    expect(paged.status).toBe(200);
    expect(paged.body.meta).toMatchObject({ page: 1, pageSize: 5 });
  });

  /**
   * The picker's search shares the public register's rule, and a lone letter
   * is refused on both: it matches most of the register and makes the trigram
   * index useless.
   */
  it('422s on a one-letter search', async () => {
    const { bearer } = await signUpVerified();

    const res = await request(app)
      .get(`${PREFIX}/profile/municipalities?search=c&page=1&pageSize=12`)
      .set('Authorization', bearer);

    expect(res.status).toBe(422);
    expect(res.body.error.details.search).toBeDefined();
  });

  it('accepts the filter row on a paged request', async () => {
    const { bearer } = await signUpVerified();

    const res = await request(app)
      .get(
        `${PREFIX}/profile/municipalities?search=cape&type=metro&province=WC&band=strong&page=1&pageSize=12`,
      )
      .set('Authorization', bearer);

    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 12 });
  });

  it('422s on a page size beyond the cap', async () => {
    const { bearer } = await signUpVerified();

    const res = await request(app)
      .get(`${PREFIX}/profile/municipalities?page=1&pageSize=100000`)
      .set('Authorization', bearer);

    expect(res.status).toBe(422);
  });

  it('404s on a year that is not a published period', async () => {
    const { bearer } = await signUpVerified();

    const res = await request(app)
      .get(`${PREFIX}/profile/municipalities?year=1999/00`)
      .set('Authorization', bearer);

    expect(res.status).toBe(404);
  });

  it('403s on the dashboard list while the address is unconfirmed', async () => {
    const { bearer } = await signUp();

    const res = await request(app)
      .get(`${PREFIX}/profile/municipalities`)
      .set('Authorization', bearer);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('401s on the dashboard list without a token', async () => {
    const res = await request(app).get(`${PREFIX}/profile/municipalities`);

    expect(res.status).toBe(401);
  });

  it('writes the profile of the caller, never one named in the body', async () => {
    const mine = await signUpVerified('mine@example.com');
    const theirs = await signUpVerified('theirs@example.com');

    await request(server)
      .put(`${PREFIX}/profile/me`)
      .set('Authorization', mine.bearer)
      // A userId in the body is ignored: the subject is the token's bearer.
      .send({ ...ANSWERS, userId: theirs.body.user.id });

    const other = await request(server)
      .get(`${PREFIX}/profile/me`)
      .set('Authorization', theirs.bearer);

    expect(other.body).toBeNull();
  });
});
