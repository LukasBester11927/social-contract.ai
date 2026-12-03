import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserRole } from '@social-contracts/shared/api-types';

const importMetricValues = vi.hoisted(() => vi.fn());
const createInvitation = vi.hoisted(() => vi.fn());
const users = vi.hoisted(() => ({
  listUsers: vi.fn(),
  findUser: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock('../imports/metric-import.service', () => ({ importMetricValues }));
vi.mock('../auth/invitation.service', () => ({ createInvitation }));
vi.mock('../admin/users.service', () => users);
vi.mock('../admin/enquiries.service', () => ({
  listEnquiries: vi.fn(),
  updateEnquiry: vi.fn(),
}));
vi.mock('../db/client', () => ({ pingDatabase: vi.fn() }));

/**
 * The account `requireAuth` looks up, which is whatever the last `bearer`
 * signed for. There is no database here, and every test makes one caller.
 */
const caller = vi.hoisted(() => ({
  account: undefined as
    | { role: UserRole; emailVerifiedAt: Date | null; disabledAt: Date | null }
    | undefined,
}));
vi.mock('../auth/current-account', () => ({
  currentAccount: async () => caller.account,
}));

// Imported after the mocks so the router picks up the stubbed services.
const { createApp } = await import('../app');
const { closeTestServer, testServer } = await import('../test-server');
const { signAccessToken } = await import('../auth/tokens.service');
const app = createApp();
const server = await testServer(app);

afterAll(() => closeTestServer(server));

const PATH = '/api/admin/municipalities/WC015/metrics/import';

/**
 * A real signed token, so requireAuth, requireVerified and requireRole are
 * exercised rather than stubbed.
 *
 * @param emailVerifiedAt Null signs a token for an unconfirmed address, which
 *   is what the verification gate turns away.
 */
async function bearer(
  role: UserRole,
  emailVerifiedAt: Date | null = new Date(),
): Promise<string> {
  caller.account = { role, emailVerifiedAt, disabledAt: null };

  return `Bearer ${await signAccessToken({
    id: 'b0a1c2d3-0000-4000-8000-000000000001',
    role,
    emailVerifiedAt,
  })}`;
}

const report = {
  importId: 'import-1',
  status: 'applied',
  municipality: { code: 'WC015', name: 'Swartland' },
  period: { id: 'period-1', label: '2024/25', start: '2024-07-01', end: '2025-06-30' },
  supersededPeriods: [],
  sourceFilename: 'readings.csv',
  rowCount: 1,
  acceptedRowCount: 1,
  rejectedRowCount: 0,
  warningCount: 0,
  issues: [],
  truncated: false,
};

const file = Buffer.from('metric_code,score\nwater_reliability,7.5\n');

describe('POST /api/admin/municipalities/:code/metrics/import', () => {
  beforeEach(() => {
    importMetricValues.mockReset();
    importMetricValues.mockResolvedValue(report);
  });

  it('refuses an anonymous upload', async () => {
    const response = await request(server)
      .post(PATH)
      .field('periodStart', '2024-07-01')
      .field('periodEnd', '2025-06-30')
      .attach('file', file, 'readings.csv');

    expect(response.status).toBe(401);
    expect(importMetricValues).not.toHaveBeenCalled();
  });

  it('refuses an ordinary user, who may not overwrite readings', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('user'))
      .field('periodStart', '2024-07-01')
      .field('periodEnd', '2025-06-30')
      .attach('file', file, 'readings.csv');

    expect(response.status).toBe(403);
    expect(importMetricValues).not.toHaveBeenCalled();
  });

  it('hands the file, the period and the uploader to the service', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('admin'))
      .field('periodStart', '2024-07-01')
      .field('periodEnd', '2025-06-30')
      .attach('file', file, 'readings.csv');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(report);
    expect(response.headers['cache-control']).toBe('no-store');

    const [call] = importMetricValues.mock.calls;
    expect(call[0]).toMatchObject({
      code: 'WC015',
      period: { start: '2024-07-01', end: '2025-06-30' },
      userId: 'b0a1c2d3-0000-4000-8000-000000000001',
    });
    expect(call[0].file.originalname).toBe('readings.csv');
    expect(call[0].file.buffer.equals(file)).toBe(true);
  });

  it('upper-cases the demarcation code, so the URL is not case sensitive', async () => {
    await request(server)
      .post('/api/admin/municipalities/wc015/metrics/import')
      .set('Authorization', await bearer('admin'))
      .field('periodStart', '2024-07-01')
      .field('periodEnd', '2025-06-30')
      .attach('file', file, 'readings.csv');

    expect(importMetricValues.mock.calls[0][0].code).toBe('WC015');
  });

  it('asks for a file when none is attached', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('admin'))
      .field('periodStart', '2024-07-01')
      .field('periodEnd', '2025-06-30');

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain('file');
    expect(importMetricValues).not.toHaveBeenCalled();
  });

  it('refuses a file type it cannot read', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('admin'))
      .field('periodStart', '2024-07-01')
      .field('periodEnd', '2025-06-30')
      .attach('file', Buffer.from('hello'), 'notes.txt');

    expect(response.status).toBe(400);
    expect(importMetricValues).not.toHaveBeenCalled();
  });

  it('will not guess the reporting period', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('admin'))
      .attach('file', file, 'readings.csv');

    expect(response.status).toBe(422);
    expect(response.body.error.details.periodStart).toBeDefined();
    expect(response.body.error.details.periodEnd).toBeDefined();
    expect(importMetricValues).not.toHaveBeenCalled();
  });

  it('refuses an end date that is not after the start', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('admin'))
      .field('periodStart', '2025-06-30')
      .field('periodEnd', '2025-06-30')
      .attach('file', file, 'readings.csv');

    expect(response.status).toBe(422);
    expect(response.body.error.details.periodEnd).toBeDefined();
    expect(importMetricValues).not.toHaveBeenCalled();
  });

  it('refuses a date the calendar does not have', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('admin'))
      .field('periodStart', '2025-02-30')
      .field('periodEnd', '2025-06-30')
      .attach('file', file, 'readings.csv');

    expect(response.status).toBe(422);
    expect(response.body.error.details.periodStart).toBeDefined();
    expect(importMetricValues).not.toHaveBeenCalled();
  });

  it('returns a rejected file as a 200 report, not an error', async () => {
    importMetricValues.mockResolvedValue({
      ...report,
      status: 'rejected',
      acceptedRowCount: 0,
      rejectedRowCount: 1,
      issues: [
        {
          severity: 'error',
          rowNumber: 2,
          columnName: 'metric_code',
          rawValue: 'invented',
          errorCode: 'UNKNOWN_METRIC',
          message: 'No metric has the code "invented"',
        },
      ],
    });

    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('admin'))
      .field('periodStart', '2024-07-01')
      .field('periodEnd', '2025-06-30')
      .attach('file', file, 'readings.csv');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('rejected');
    expect(response.body.issues[0].errorCode).toBe('UNKNOWN_METRIC');
  });
});

/**
 * The flow end to end is covered against a real database in
 * `../auth/invitation.route.spec.ts`. What is worth having here is the gate,
 * which has to hold whether or not anyone has run `npm run db:up`.
 */
describe('POST /api/admin/invitations', () => {
  const PATH = '/api/admin/invitations';

  beforeEach(() => {
    createInvitation.mockReset();
    createInvitation.mockResolvedValue({
      id: 'invitation-1',
      email: 'nomsa@example.com',
      role: 'user',
      expiresAt: '2026-01-08T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      acceptedAt: null,
    });
  });

  it('refuses an anonymous caller', async () => {
    const response = await request(server)
      .post(PATH)
      .send({ email: 'nomsa@example.com' });

    expect(response.status).toBe(401);
    expect(createInvitation).not.toHaveBeenCalled();
  });

  it('refuses an ordinary user, who may not hand out accounts', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('user'))
      .send({ email: 'nomsa@example.com' });

    expect(response.status).toBe(403);
    expect(createInvitation).not.toHaveBeenCalled();
  });

  it('defaults the role and names the inviting admin', async () => {
    const response = await request(server)
      .post(PATH)
      .set('Authorization', await bearer('admin'))
      .send({ email: '  Nomsa@Example.com ' });

    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');

    const [input, invitedBy] = createInvitation.mock.calls[0];
    // Trimmed and lower-cased by the schema, so the stored address and the
    // lower(email) index on users agree about what was invited. The empty
    // municipality list is a default rather than an omission: an admin can
    // invite somebody before it is settled which municipalities are theirs,
    // and the directory fills them in afterwards.
    expect(input).toEqual({
      email: 'nomsa@example.com',
      role: 'user',
      municipalityCodes: [],
    });
    expect(invitedBy).toBe('b0a1c2d3-0000-4000-8000-000000000001');
  });
});

/**
 * As with the invitations above, the behaviour is covered against a real
 * database in `../admin/users.route.spec.ts`. The gate is what has to hold
 * whether or not anyone has run `npm run db:up`.
 */
describe('admin user routes', () => {
  const ACTOR = 'b0a1c2d3-0000-4000-8000-000000000001';

  const record = {
    id: 'c0ffee00-0000-4000-8000-000000000002',
    email: 'nomsa@example.com',
    displayName: null,
    role: 'user',
    emailVerifiedAt: null,
    lastLoginAt: null,
    disabledAt: null,
    onboardingCompletedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  beforeEach(() => {
    users.listUsers.mockReset().mockResolvedValue({
      items: [record],
      meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
    });
    users.findUser.mockReset().mockResolvedValue(record);
    users.updateUser.mockReset().mockResolvedValue(record);
  });

  it('refuses an anonymous caller', async () => {
    const response = await request(server).get('/api/admin/users');

    expect(response.status).toBe(401);
    expect(users.listUsers).not.toHaveBeenCalled();
  });

  it('refuses an admin who has not confirmed their address', async () => {
    // Role does not outrank verification. The whole admin router sits behind
    // `requireVerified`, so this holds for every route added under it.
    const response = await request(server)
      .get('/api/admin/users')
      .set('Authorization', await bearer('admin', null));

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(users.listUsers).not.toHaveBeenCalled();
  });

  it('refuses an ordinary user', async () => {
    const response = await request(server)
      .get('/api/admin/users')
      .set('Authorization', await bearer('user'));

    expect(response.status).toBe(403);
    expect(users.listUsers).not.toHaveBeenCalled();
  });

  it('hands the parsed filters to the service', async () => {
    const response = await request(server)
      .get('/api/admin/users?role=user,admin&status=active&page=2')
      .set('Authorization', await bearer('admin'));

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(users.listUsers.mock.calls[0][0]).toEqual({
      role: ['user', 'admin'],
      status: 'active',
      page: 2,
      pageSize: 25,
    });
  });

  it('names the admin making a change from the token, never the body', async () => {
    const response = await request(server)
      .patch(`/api/admin/users/${record.id}`)
      .set('Authorization', await bearer('admin'))
      .send({ role: 'admin', actorUserId: 'someone-else' });

    expect(response.status).toBe(200);
    expect(users.updateUser.mock.calls[0]).toEqual([
      record.id,
      { role: 'admin' },
      ACTOR,
    ]);
  });
});

describe('POST /api/admin/media', () => {
  it('will not file an import backup where it would be served unsigned', async () => {
    const response = await request(server)
      .post('/api/admin/media')
      .set('Authorization', await bearer('admin'))
      .field('folder', 'imports')
      .field('visibility', 'public')
      .attach('file', Buffer.from('%PDF-1.4'), 'readings.pdf');

    expect(response.status).toBe(422);
    expect(response.body.error.details.visibility).toBeDefined();
  });
});
