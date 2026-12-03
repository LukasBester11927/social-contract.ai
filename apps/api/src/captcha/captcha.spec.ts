import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { resetEnv } from '../config/env';
import { errorHandler } from '../middleware/error-handler';
import { requireCaptcha } from '../middleware/require-captcha';
import { closeTestServer, testServer } from '../test-server';
import {
  AcceptingVerifier,
  captcha,
  RecaptchaVerifier,
  setCaptchaVerifier,
  UnconfiguredVerifier,
} from './captcha';

/** A siteverify answer, as `fetch` would hand it back. */
function siteverify(body: object, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A bare route behind the middleware, so the tests see it and nothing else. */
const form = express();
form.use(express.json());
form.post('/form', requireCaptcha, (req, res) => {
  res.status(201).json(req.body);
});
form.use(errorHandler);

const formServer = await testServer(form);
const apiServer = await testServer(createApp());

afterAll(async () => {
  await closeTestServer(formServer);
  await closeTestServer(apiServer);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetEnv();
  setCaptchaVerifier(undefined);
});

describe('RecaptchaVerifier', () => {
  it('posts the secret, the token and the caller to siteverify', async () => {
    const fetch = vi.fn(async () => siteverify({ success: true }));
    vi.stubGlobal('fetch', fetch);

    const passed = await new RecaptchaVerifier('secret').verify('token', '203.0.113.9');

    expect(passed).toBe(true);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://www.google.com/recaptcha/api/siteverify');
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      secret: 'secret',
      response: 'token',
      remoteip: '203.0.113.9',
    });
  });

  it('answers false for a token Google refuses, such as a reused one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        siteverify({ success: false, 'error-codes': ['timeout-or-duplicate'] }),
      ),
    );

    expect(await new RecaptchaVerifier('secret').verify('token', undefined)).toBe(
      false,
    );
  });

  it('answers false for no token without asking Google', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    expect(await new RecaptchaVerifier('secret').verify('', undefined)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('throws when siteverify itself fails, rather than guessing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => siteverify({}, 503)),
    );

    await expect(
      new RecaptchaVerifier('secret').verify('token', undefined),
    ).rejects.toThrow(/503/);
  });
});

describe('captcha()', () => {
  it('checks with Google once a secret is configured', () => {
    vi.stubEnv('RECAPTCHA_SITE_KEY', 'site');
    vi.stubEnv('RECAPTCHA_SECRET_KEY', 'secret');

    expect(captcha()).toBeInstanceOf(RecaptchaVerifier);
  });

  it('accepts everything outside production with no keys', () => {
    expect(captcha()).toBeInstanceOf(AcceptingVerifier);
  });

  it('refuses every submission in production with no keys', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    const verifier = captcha();

    expect(verifier).toBeInstanceOf(UnconfiguredVerifier);
    await expect(verifier.verify('token', undefined)).rejects.toThrow(/configured/);
  });
});

describe('requireCaptcha', () => {
  const server = formServer;

  it('lets a passing token through to the route', async () => {
    const verify = vi.fn(async () => true);
    setCaptchaVerifier({ verify });

    const res = await request(server)
      .post('/form')
      .send({ captchaToken: 'good', a: 1 });

    expect(res.status).toBe(201);
    expect(verify).toHaveBeenCalledWith('good', expect.any(String));
  });

  it('refuses a token that does not pass', async () => {
    setCaptchaVerifier({ verify: async () => false });

    const res = await request(server).post('/form').send({ captchaToken: 'bad' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CAPTCHA_FAILED');
  });

  it.each([{}, { captchaToken: 42 }])(
    'asks about an empty token when given %o',
    async (body) => {
      const verify = vi.fn(async () => false);
      setCaptchaVerifier({ verify });

      const res = await request(server).post('/form').send(body);

      expect(res.status).toBe(400);
      expect(verify).toHaveBeenCalledWith('', expect.any(String));
    },
  );

  it('refuses an oversized token without forwarding it', async () => {
    const verify = vi.fn(async () => true);
    setCaptchaVerifier({ verify });

    const res = await request(server)
      .post('/form')
      .send({ captchaToken: 'x'.repeat(5000) });

    expect(res.status).toBe(400);
    expect(verify).not.toHaveBeenCalled();
  });

  it('fails closed when the verifier cannot answer', async () => {
    setCaptchaVerifier({
      verify: async () => {
        throw new Error('Google is down');
      },
    });

    const res = await request(server).post('/form').send({ captchaToken: 'good' });

    expect(res.status).toBe(500);
  });
});

describe('GET /api/config', () => {
  const server = apiServer;

  it('hands out the site key and nothing secret', async () => {
    vi.stubEnv('RECAPTCHA_SITE_KEY', 'site');
    vi.stubEnv('RECAPTCHA_SECRET_KEY', 'secret');

    const res = await request(server).get('/api/config');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ recaptchaSiteKey: 'site' });
  });

  it('says null when no captcha is configured', async () => {
    const res = await request(server).get('/api/config');

    expect(res.body).toEqual({ recaptchaSiteKey: null });
  });
});
