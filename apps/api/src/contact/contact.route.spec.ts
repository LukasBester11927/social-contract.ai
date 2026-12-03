import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { setCaptchaVerifier } from '../captcha/captcha';
import { resetEnv } from '../config/env';
import { closeDatabase, db, pingDatabase } from '../db/client';
import {
  contactEnquiry,
  country,
  municipality,
  municipalityType,
  province,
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

const server = await testServer(createApp());

afterAll(() => closeTestServer(server));

const URL = '/api/contact-enquiries';

const VALID = {
  fullName: 'Thandi Nkosi',
  email: 'thandi@example.test',
  phone: '082 123 4567',
  subject: 'Data access for research',
  message: 'We would like to discuss access to the underlying metric data.\nThanks.',
  sourcePage: '/contact',
  consentGiven: true,
  captchaToken: 'passes-with-no-keys',
};

/** One municipality, so an enquiry can name it by code. */
async function seedMunicipality(): Promise<void> {
  const [za] = await db
    .insert(country)
    .values({ isoCode: 'ZA', name: 'South Africa', slug: 'south-africa' })
    .returning({ id: country.id });

  const [ec] = await db
    .insert(province)
    .values({
      countryId: za.id,
      code: 'ZA-EC',
      abbreviation: 'EC',
      name: 'Eastern Cape (test)',
      slug: 'eastern-cape-test',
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

  await db.insert(municipality).values({
    demarcationCode: 'CE1',
    name: 'Contact Test Municipality',
    slug: 'ce1-test',
    provinceId: ec.id,
    municipalityTypeId: local.id,
    isPublished: true,
  });
}

const clearFixtures = () =>
  db.execute(
    sql`truncate table contact_enquiry, municipality, province, country, municipality_type cascade`,
  );

describe.skipIf(!reachable)('POST /api/contact-enquiries', () => {
  beforeAll(async () => {
    await clearFixtures();
    await seedMunicipality();
  });

  // Every request comes from loopback, so the five-an-hour limit would trip
  // part way through the file without this.
  afterEach(async () => {
    await db.delete(contactEnquiry);
    sent.length = 0;
    failNextSend = false;
    setCaptchaVerifier(undefined);
  });

  afterAll(async () => {
    await clearFixtures();
    await closeDatabase();
  });

  it('stores the enquiry and forwards it with the sender as Reply-To', async () => {
    const res = await request(server).post(URL).send(VALID);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), createdAt: expect.any(String) });

    const [row] = await db
      .select()
      .from(contactEnquiry)
      .where(eq(contactEnquiry.id, res.body.id));
    expect(row.fullName).toBe('Thandi Nkosi');
    expect(row.emailedAt).not.toBeNull();

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('enquiries@example.test');
    expect(sent[0].replyTo).toBe('thandi@example.test');
    expect(sent[0].subject).toBe('Contact enquiry: Data access for research');
    expect(sent[0].body).toContain('From: Thandi Nkosi <thandi@example.test>');
    expect(sent[0].body).toContain('Phone: 082 123 4567');
    expect(sent[0].body).toContain(VALID.message);
    expect(sent[0].body).toContain(`Reference ${res.body.id}`);
    expect(sent[0].html).toContain('underlying metric data.<br>Thanks.');
  });

  it('names the municipality an enquiry is about, and leaves out what was not given', async () => {
    const res = await request(server).post(URL).send({
      fullName: 'Sipho Dlamini',
      email: 'sipho@example.test',
      message: 'A question about this municipality in particular.',
      enquiryType: 'media',
      municipalityCode: 'ce1',
      consentGiven: true,
      captchaToken: 'passes-with-no-keys',
    });

    expect(res.status).toBe(201);
    expect(sent[0].subject).toBe('Contact enquiry: from Sipho Dlamini');
    expect(sent[0].body).toContain('Municipality: Contact Test Municipality (CE1)');
    expect(sent[0].body).toContain('Enquiry type: Media');
    expect(sent[0].body).not.toContain('Phone:');
    expect(sent[0].body).not.toContain('Organisation:');
  });

  it('escapes what the sender wrote in the HTML part', async () => {
    await request(server)
      .post(URL)
      .send({
        ...VALID,
        fullName: 'Thandi <b>Nkosi</b>',
        message: '<img src=x onerror=alert(1)>',
      });

    expect(sent[0].html).not.toContain('<img src=x');
    expect(sent[0].html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(sent[0].html).toContain('Thandi &lt;b&gt;Nkosi&lt;/b&gt;');
  });

  it('still answers 201 when the mail fails, and leaves emailed_at null', async () => {
    failNextSend = true;

    const res = await request(server).post(URL).send(VALID);

    expect(res.status).toBe(201);
    const [row] = await db
      .select()
      .from(contactEnquiry)
      .where(eq(contactEnquiry.id, res.body.id));
    expect(row.emailedAt).toBeNull();
  });

  it('stores without mailing when no address is configured', async () => {
    const configured = process.env.CONTACT_ENQUIRY_EMAIL;
    delete process.env.CONTACT_ENQUIRY_EMAIL;
    resetEnv();

    try {
      const res = await request(server).post(URL).send(VALID);

      expect(res.status).toBe(201);
      expect(sent).toHaveLength(0);
      expect(await db.select().from(contactEnquiry)).toHaveLength(1);
    } finally {
      process.env.CONTACT_ENQUIRY_EMAIL = configured;
      resetEnv();
    }
  });

  it('stores and sends nothing when the captcha does not pass', async () => {
    setCaptchaVerifier({ verify: async () => false });

    const res = await request(server).post(URL).send(VALID);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CAPTCHA_FAILED');
    expect(await db.select().from(contactEnquiry)).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it('sends nothing for an enquiry naming a municipality that does not exist', async () => {
    const res = await request(server)
      .post(URL)
      .send({ ...VALID, municipalityCode: 'NOPE1' });

    expect(res.status).toBe(422);
    expect(sent).toHaveLength(0);
  });
});
