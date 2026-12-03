import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env';
import { logger } from '../config/logger';

/** One object on its way into the bucket. */
export interface PutObjectInput {
  /** The full key, prefix included. Build it with `buildStorageKey`. */
  key: string;
  body: Buffer;
  contentType: string;
  /**
   * The name a browser should save the file under. Written to the object's
   * `Content-Disposition`, so a key of `reports/8f2c.pdf` still downloads as
   * `kouga-2024-25.pdf`.
   */
  filename?: string;
  /** Overrides the default, which is a year for public objects and none otherwise. */
  cacheControl?: string;
}

/** What the bucket says about an object once it is written. */
export interface StoredObject {
  bucket: string;
  key: string;
  byteSize: number;
  /** S3's own identifier for the bytes, quotes stripped. Null from a store that has none. */
  etag: string | null;
}

export interface SignedUrlOptions {
  /** Seconds. Defaults to `S3_SIGNED_URL_TTL`. */
  expiresIn?: number;
  /** Ask for the object as an attachment under this name. */
  downloadAs?: string;
}

/**
 * Every byte that leaves or enters this API goes through here.
 *
 * One interface over S3 and MinIO because there is nothing to choose between
 * them at this level: MinIO speaks the same protocol, which is the entire
 * reason development runs against it rather than against a folder on disk. A
 * folder would never exercise signing, the credential chain or path-style
 * addressing, so the first run of that code would be in production.
 */
export interface ObjectStore {
  /** The bucket writes land in, recorded on every `media_asset` row. */
  readonly bucket: string;
  put(input: PutObjectInput): Promise<StoredObject>;
  /** Reads an object back in full. For small files: everything else should redirect. */
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  /** A time-limited URL that anyone holding it can fetch. */
  signedUrl(key: string, options?: SignedUrlOptions): Promise<string>;
  /**
   * The durable URL for an object under the public prefix, or null when no
   * public base URL is configured.
   */
  publicUrl(key: string): string | null;
}

/**
 * Percent-encode a key for a URL without encoding the slashes.
 *
 * `encodeURIComponent` on the whole key turns every `/` into `%2F`, which S3
 * reads as a single segment name rather than a path, and the object is not
 * found. Segment by segment keeps the shape and still escapes the spaces and
 * accents a filename can carry.
 */
function encodeKey(key: string): string {
  return key.split('/').map(encodeURIComponent).join('/');
}

/**
 * A `Content-Disposition` value that survives a filename with a comma, a quote
 * or a newline in it.
 *
 * The header goes out in a signed URL's query string, so an unescaped filename
 * is a header the caller writes. RFC 5987 encoding sidesteps the quoting rules
 * altogether, and the ASCII fallback is there for clients that ignore it.
 */
function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\w.-]+/g, '_');

  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** Writes to S3, or to anything that speaks it. */
export class S3ObjectStore implements ObjectStore {
  readonly bucket: string;
  private readonly client: S3Client;
  private readonly ttl: number;
  private readonly publicBaseUrl: string | undefined;

  constructor() {
    const config = env();

    if (!config.S3_BUCKET) {
      throw new Error('S3ObjectStore needs S3_BUCKET');
    }

    this.bucket = config.S3_BUCKET;
    this.ttl = config.S3_SIGNED_URL_TTL;
    this.publicBaseUrl = config.S3_PUBLIC_BASE_URL?.replace(/\/+$/, '');

    this.client = new S3Client({
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT,
      // MinIO serves path style only, unless every bucket has its own DNS
      // name. AWS has deprecated it, so the default follows the endpoint.
      forcePathStyle: config.S3_FORCE_PATH_STYLE ?? Boolean(config.S3_ENDPOINT),
      // Undefined hands the SDK back to its own provider chain, which is what
      // picks up the task role on ECS and the instance role on EC2. Only
      // MinIO and a machine outside AWS need the pair below.
      credentials: config.S3_ACCESS_KEY_ID
        ? {
            accessKeyId: config.S3_ACCESS_KEY_ID,
            secretAccessKey: config.S3_SECRET_ACCESS_KEY as string,
          }
        : undefined,
    });
  }

  /**
   * No ACL is set, on purpose.
   *
   * A bucket created this decade blocks public ACLs outright, so
   * `public-read` is not a slightly weaker choice but a request that fails.
   * What makes the `public/` prefix readable is a bucket policy, or a
   * CloudFront origin access control in front of it; locally it is the
   * `mc anonymous set download` the MinIO init container runs.
   */
  async put(input: PutObjectInput): Promise<StoredObject> {
    const result = await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: input.key,
        Body: input.body,
        ContentType: input.contentType,
        ContentDisposition: input.filename
          ? contentDisposition(input.filename)
          : undefined,
        CacheControl: input.cacheControl,
      }),
    );

    return {
      bucket: this.bucket,
      key: input.key,
      byteSize: input.body.byteLength,
      etag: result.ETag?.replace(/"/g, '') ?? null,
    };
  }

  async get(key: string): Promise<Buffer> {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );

    if (!result.Body) {
      throw new Error(`Object ${key} came back with no body`);
    }

    return Buffer.from(await result.Body.transformToByteArray());
  }

  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async signedUrl(key: string, options: SignedUrlOptions = {}): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentDisposition: options.downloadAs
          ? contentDisposition(options.downloadAs)
          : undefined,
      }),
      { expiresIn: options.expiresIn ?? this.ttl },
    );
  }

  publicUrl(key: string): string | null {
    return this.publicBaseUrl ? `${this.publicBaseUrl}/${encodeKey(key)}` : null;
  }

  /** Releases the SDK's sockets, so the process can exit. */
  close(): void {
    this.client.destroy();
  }
}

/**
 * Keeps objects in a Map. The test double, and nothing else.
 *
 * Signed URLs from it point at `memory:`, which no client can fetch. That is
 * deliberate: a test asserting on a redirect wants to see the key and the
 * expiry, and anything that looks fetchable would invite a test to try.
 */
export class MemoryObjectStore implements ObjectStore {
  readonly bucket = 'memory';
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  async put(input: PutObjectInput): Promise<StoredObject> {
    this.objects.set(input.key, { body: input.body, contentType: input.contentType });

    return {
      bucket: this.bucket,
      key: input.key,
      byteSize: input.body.byteLength,
      etag: null,
    };
  }

  async get(key: string): Promise<Buffer> {
    const stored = this.objects.get(key);

    if (!stored) {
      throw new Error(`No object at ${key}`);
    }

    return stored.body;
  }

  async remove(key: string): Promise<void> {
    this.objects.delete(key);
  }

  async signedUrl(key: string, options: SignedUrlOptions = {}): Promise<string> {
    const expiresIn = options.expiresIn ?? 900;

    return `memory:${this.bucket}/${encodeKey(key)}?expires_in=${expiresIn}`;
  }

  publicUrl(key: string): string | null {
    return `memory:${this.bucket}/${encodeKey(key)}`;
  }
}

/**
 * The store for a deployment with no bucket. Every method throws.
 *
 * There is no useful stand-in for object storage the way `LoggingMailer` is
 * one for a relay: a cover that was never written cannot be served later, and
 * an upload that quietly went nowhere is worse than one that failed. So an
 * unconfigured API answers 500 on the routes that touch files and serves the
 * rest of itself normally.
 */
export class UnconfiguredObjectStore implements ObjectStore {
  readonly bucket = '';

  private fail(): never {
    logger.error('Object storage is not configured: set S3_BUCKET');

    throw new Error('Object storage is not configured');
  }

  async put(): Promise<StoredObject> {
    this.fail();
  }

  async get(): Promise<Buffer> {
    this.fail();
  }

  async remove(): Promise<void> {
    this.fail();
  }

  async signedUrl(): Promise<string> {
    this.fail();
  }

  publicUrl(): string | null {
    return null;
  }
}

let cached: ObjectStore | undefined;

/**
 * The object store for this process.
 *
 * `S3_BUCKET` is the switch, exactly as `SMTP_HOST` is for mail. Development
 * points it at the MinIO container from `docker-compose.dev.yml`, so the
 * signing and the credential handling that run in production run locally too.
 *
 * @returns `S3ObjectStore` when a bucket is configured. Otherwise the memory
 *   store under test, so a suite that never touches files needs no setup, and
 *   a store that throws everywhere else.
 */
export function objectStore(): ObjectStore {
  if (cached) {
    return cached;
  }

  const config = env();

  cached = config.S3_BUCKET
    ? new S3ObjectStore()
    : config.NODE_ENV === 'test'
      ? new MemoryObjectStore()
      : new UnconfiguredObjectStore();

  return cached;
}

/**
 * Swap the store. Tests use this to read back what would have been uploaded.
 *
 * @param replacement The stand-in, or undefined to let the next `objectStore`
 *   choose again. Closes whatever it replaces so no S3 client is stranded.
 */
export function setObjectStore(replacement: ObjectStore | undefined): void {
  closeObjectStore();
  cached = replacement;
}

/** Close the current store and forget it. Safe when there is nothing to close. */
export function closeObjectStore(): void {
  if (cached instanceof S3ObjectStore) {
    cached.close();
  }

  cached = undefined;
}
