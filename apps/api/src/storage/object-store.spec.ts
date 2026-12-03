import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetEnv } from '../config/env';
import { buildStorageKey } from '../media/media.service';
import {
  MemoryObjectStore,
  S3ObjectStore,
  UnconfiguredObjectStore,
  closeObjectStore,
  objectStore,
} from './object-store';

const original = { ...process.env };

/**
 * Drop the memoised environment before each test as well as after: by the
 * time the first test body runs, importing `config/logger` has already cached
 * it. The same trap `mailer.spec.ts` documents.
 */
beforeEach(() => {
  resetEnv();
  closeObjectStore();
});

afterEach(() => {
  process.env = { ...original };
  resetEnv();
  closeObjectStore();
});

/** The settings that point the client at a local MinIO. */
function configureMinio(): void {
  process.env.S3_BUCKET = 'social-contracts-test';
  process.env.S3_ENDPOINT = 'http://localhost:9000';
  process.env.S3_ACCESS_KEY_ID = 'test-key';
  process.env.S3_SECRET_ACCESS_KEY = 'test-secret';
  process.env.S3_REGION = 'us-east-1';
}

describe('objectStore', () => {
  it('talks to S3 once a bucket is configured', () => {
    configureMinio();

    expect(objectStore()).toBeInstanceOf(S3ObjectStore);
  });

  it('keeps objects in memory under test when no bucket is configured', () => {
    delete process.env.S3_BUCKET;
    process.env.NODE_ENV = 'test';

    expect(objectStore()).toBeInstanceOf(MemoryObjectStore);
  });

  it('refuses rather than pretending in production', () => {
    delete process.env.S3_BUCKET;
    process.env.NODE_ENV = 'production';

    expect(objectStore()).toBeInstanceOf(UnconfiguredObjectStore);
  });

  it('throws on every call when nothing is configured', async () => {
    await expect(new UnconfiguredObjectStore().signedUrl()).rejects.toThrow(
      'not configured',
    );
  });
});

describe('S3ObjectStore', () => {
  it('signs a URL against the configured endpoint, path style', async () => {
    configureMinio();
    const url = await objectStore().signedUrl('private/publications/report.pdf');

    // Path style, because MinIO has no DNS for a bucket. Without it the
    // request goes to social-contracts-test.localhost and resolves nowhere.
    expect(url).toContain(
      'http://localhost:9000/social-contracts-test/private/publications/report.pdf',
    );
    expect(url).toContain('X-Amz-Signature=');
  });

  it('honours the configured expiry', async () => {
    configureMinio();
    process.env.S3_SIGNED_URL_TTL = '60';

    expect(await objectStore().signedUrl('private/a.pdf')).toContain(
      'X-Amz-Expires=60',
    );
  });

  it('escapes a key without swallowing its slashes', async () => {
    configureMinio();
    const url = await objectStore().signedUrl('public/covers/a file.png');

    // Percent-encoded per segment. `encodeURIComponent` over the whole key
    // would turn the separators into %2F and S3 would look for one object
    // whose name contains slashes.
    expect(url).toContain('/public/covers/a%20file.png');
  });

  it('serves a public object from the public base URL when there is one', () => {
    configureMinio();
    process.env.S3_PUBLIC_BASE_URL = 'https://cdn.example.test/';

    expect(objectStore().publicUrl('public/covers/cover.png')).toBe(
      'https://cdn.example.test/public/covers/cover.png',
    );
  });

  it('has no public URL to give when no base is configured', () => {
    configureMinio();
    delete process.env.S3_PUBLIC_BASE_URL;

    expect(objectStore().publicUrl('public/covers/cover.png')).toBeNull();
  });
});

describe('MemoryObjectStore', () => {
  it('reads back what it was given', async () => {
    const store = new MemoryObjectStore();
    await store.put({
      key: 'private/imports/sheet.csv',
      body: Buffer.from('code,value\n'),
      contentType: 'text/csv',
    });

    expect((await store.get('private/imports/sheet.csv')).toString()).toBe(
      'code,value\n',
    );

    await store.remove('private/imports/sheet.csv');
    await expect(store.get('private/imports/sheet.csv')).rejects.toThrow();
  });
});

describe('buildStorageKey', () => {
  it('files a public asset under the public prefix', () => {
    delete process.env.S3_KEY_PREFIX;

    expect(buildStorageKey('public', 'covers', 'Cover Image.PNG')).toMatch(
      /^public\/covers\/[0-9a-f-]{36}\.png$/,
    );
  });

  it('files everything else under private', () => {
    delete process.env.S3_KEY_PREFIX;

    expect(buildStorageKey('private', 'publications', 'report.pdf')).toMatch(
      /^private\/publications\//,
    );
  });

  it('puts the environment prefix in front, with exactly one slash', () => {
    process.env.S3_KEY_PREFIX = '/staging/';

    expect(buildStorageKey('public', 'logos', 'logo.svg')).toMatch(
      /^staging\/public\/logos\//,
    );
  });

  it('keeps nothing of the uploaded name but its extension', () => {
    delete process.env.S3_KEY_PREFIX;
    const key = buildStorageKey('private', 'invoices', '../../etc/passwd.pdf');

    expect(key).not.toContain('..');
    expect(key.endsWith('.pdf')).toBe(true);
  });
});
