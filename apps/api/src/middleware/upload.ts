import {
  METRIC_IMPORT_EXTENSIONS,
  METRIC_IMPORT_MAX_BYTES,
} from '@social-contracts/shared/api-types';
import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { BadRequestError } from '../errors/http-error';

/**
 * The ceiling on an uploaded spreadsheet, as it arrives.
 *
 * Small enough that holding it in memory is not a way to exhaust the
 * process. An xlsx is a zip, though, and what it expands to once opened is
 * checked separately by `assertImportableContent`, which this limit alone
 * would not cover.
 */
export const MAX_UPLOAD_BYTES = METRIC_IMPORT_MAX_BYTES;

/**
 * The ceiling on a media upload. Larger, because a typeset report with charts
 * and scanned exhibits in it runs to tens of megabytes and a spreadsheet does
 * not.
 *
 * Still in memory, so it is also the heap one request can claim: at
 * twenty-five megabytes a handful of concurrent uploads is fine and a hundred
 * is not. Past that a file wants a browser uploading straight to S3 with a
 * signed PUT, which is a different endpoint and a different flow, not a
 * bigger number here.
 */
export const MAX_MEDIA_UPLOAD_BYTES = 25 * 1024 * 1024;

/**
 * The ceiling on a cover image.
 *
 * A card thumbnail, not a print asset. Five megabytes is already generous for
 * one and keeps a publication upload's worst case at
 * `MAX_MEDIA_UPLOAD_BYTES + MAX_IMAGE_BYTES` in memory.
 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export const SPREADSHEET_EXTENSIONS: string[] = [...METRIC_IMPORT_EXTENSIONS];
export const DOCUMENT_EXTENSIONS = ['.pdf'];

/**
 * Cover art. Raster only, and no SVG, for the reason
 * {@link MEDIA_CONTENT_TYPES} gives.
 *
 * No `.gif` either, unlike the media library. A cover is a still, and an
 * animated one on a library card is nobody's intention.
 */
export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

/**
 * What a media upload may be, and what each one is served as.
 *
 * The content type comes from this table rather than from the browser's
 * `Content-Type`. That header is written by the client, it is stored on the
 * object, and S3 hands it straight back to the next reader: a file uploaded
 * as `text/html` and served from the public bucket would run as a page on
 * that origin. Deriving it from an extension we allow means the worst a
 * caller can do is mislabel their own file.
 *
 * No SVG, for the same reason. An SVG is a document that can carry script,
 * and there is no way to serve one as an image without also serving it as
 * markup.
 */
const MEDIA_CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.csv': 'text/csv',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/**
 * The type to store an upload under.
 *
 * @param filename The name the file was uploaded with.
 * @returns The mapped type, or `application/octet-stream` for an extension
 *   that is not in the table, which downloads rather than renders.
 */
export function mediaContentType(filename: string): string {
  const match = /\.[a-z0-9]+$/i.exec(filename.toLowerCase());

  return (match && MEDIA_CONTENT_TYPES[match[0]]) ?? 'application/octet-stream';
}

/** The extensions a media upload may use, in the order the error message lists them. */
export const MEDIA_EXTENSIONS = Object.keys(MEDIA_CONTENT_TYPES);

/** How a call to {@link singleUpload} differs from the spreadsheet default. */
export interface UploadOptions {
  /** Accepted filename endings, lower case and with the dot. */
  extensions?: string[];
  maxBytes?: number;
}

/**
 * Files are held in memory, never written to disk.
 *
 * Nothing here needs a second pass over the bytes, the upload is forwarded to
 * the bucket from the same buffer, and a temporary file is a thing to clean
 * up, a thing to leak, and a thing to fill a container's disk with when a
 * request is abandoned halfway.
 */
const storage = multer.memoryStorage();

/** What one form field will accept. */
export interface UploadField {
  name: string;
  extensions: string[];
  maxBytes: number;
}

function build(fields: UploadField[]) {
  const byName = new Map(fields.map((field) => [field.name, field]));

  return multer({
    storage,
    limits: {
      // Multer applies one size limit across every part, so the largest
      // field's ceiling is what it enforces. The per-field limit is checked
      // in `multiUpload` once the sizes are known, which is the only place
      // they can be told apart.
      fileSize: Math.max(...fields.map((field) => field.maxBytes)),
      files: fields.length,
      // An upload carries a form field or two alongside the file. A
      // publication carries about a dozen, so this is set clear of that
      // rather than at the two an import needs.
      fields: 30,
      parts: 40,
    },
    fileFilter: (_req, file, callback) => {
      const field = byName.get(file.fieldname);

      if (!field) {
        callback(new BadRequestError(`Unexpected file field "${file.fieldname}"`));
        return;
      }

      const name = file.originalname.toLowerCase();
      const allowed = field.extensions.some((extension) => name.endsWith(extension));

      // Refused by name rather than by MIME type. Browsers, curl and Excel
      // itself disagree about what an xlsx is called, and a client that sends
      // application/octet-stream is not doing anything wrong.
      if (!allowed) {
        callback(
          new BadRequestError(
            `Upload one of ${field.extensions.join(', ')} in "${field.name}"`,
          ),
        );
        return;
      }

      callback(null, true);
    },
  });
}

/**
 * Enforce each field's own size ceiling.
 *
 * Multer has a single `fileSize` limit for the whole request, so a request
 * carrying both a 25MB PDF and a cover image has to allow 25MB for both
 * parts. Without this a 20MB "thumbnail" would sail through.
 *
 * @throws BadRequestError Naming the field that is too big.
 */
function checkSizes(files: Express.Multer.File[], fields: UploadField[]): void {
  const byName = new Map(fields.map((field) => [field.name, field]));

  for (const file of files) {
    const field = byName.get(file.fieldname);

    if (field && file.size > field.maxBytes) {
      throw new BadRequestError(
        `The file in "${field.name}" is larger than ${field.maxBytes / (1024 * 1024)}MB`,
      );
    }
  }
}

/** Turn multer's own refusals into the errors the rest of the API speaks. */
function toHttpError(error: MulterError, maxBytes: number): BadRequestError {
  switch (error.code) {
    case 'LIMIT_FILE_SIZE':
      return new BadRequestError(
        `That file is larger than ${maxBytes / (1024 * 1024)}MB`,
      );
    case 'LIMIT_FILE_COUNT':
    case 'LIMIT_UNEXPECTED_FILE':
      return new BadRequestError(
        `Send exactly one file, in the "${error.field}" field`,
      );
    default:
      return new BadRequestError(`That upload could not be read: ${error.message}`);
  }
}

/**
 * Accept a single `multipart/form-data` file, with the other form fields
 * landing on `req.body`.
 *
 * Multer reports its limits by passing a `MulterError` to `next`, which the
 * error handler would otherwise turn into a 500 with the message withheld.
 * Rewriting them here is what makes "your file is too big" reach the person
 * who can do something about it.
 *
 * @param field The form field carrying the file.
 * @param options Defaults to the spreadsheet rules the metric import wants.
 *   Pass `MEDIA_EXTENSIONS` and `MAX_MEDIA_UPLOAD_BYTES` for the media
 *   library.
 */
export function singleUpload(
  field: string,
  options: UploadOptions = {},
): RequestHandler {
  const spec: UploadField = {
    name: field,
    extensions: options.extensions ?? SPREADSHEET_EXTENSIONS,
    maxBytes: options.maxBytes ?? MAX_UPLOAD_BYTES,
  };
  const handler = build([spec]).single(field);

  return (req, res, next) => {
    handler(req, res, (error: unknown) => {
      if (error instanceof MulterError) {
        next(toHttpError(error, spec.maxBytes));
        return;
      }

      next(error);
    });
  };
}

/**
 * Accept several named `multipart/form-data` files, each with its own rules.
 *
 * `req.files` arrives as a map of field name to array, which is awkward
 * everywhere it is read, so this flattens it onto `req.file<name>`-style
 * access through {@link uploadedFile} instead.
 *
 * @param fields One entry per accepted field. A file in any other field is a
 *   400 rather than being ignored, so a client with a typo in its field name
 *   is told rather than quietly having its upload dropped.
 */
export function multiUpload(fields: UploadField[]): RequestHandler {
  const largest = Math.max(...fields.map((field) => field.maxBytes));
  const handler = build(fields).fields(
    fields.map((field) => ({ name: field.name, maxCount: 1 })),
  );

  return (req, res, next) => {
    handler(req, res, (error: unknown) => {
      if (error instanceof MulterError) {
        next(toHttpError(error, largest));
        return;
      }

      if (error) {
        next(error);
        return;
      }

      try {
        checkSizes(Object.values(uploadedFiles(req)), fields);
        next();
      } catch (sizeError) {
        next(sizeError);
      }
    });
  };
}

/** The files `multiUpload` parsed, as a plain map of field name to file. */
function uploadedFiles(req: {
  files?: Record<string, Express.Multer.File[]> | Express.Multer.File[];
}): Record<string, Express.Multer.File> {
  const files = req.files;

  if (!files || Array.isArray(files)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(files)
      .map(([name, list]) => [name, list[0]] as const)
      .filter(([, file]) => file !== undefined),
  );
}

/**
 * One named file from a `multiUpload` request, or undefined when it was not
 * sent.
 *
 * @param req The request, after `multiUpload` has run.
 * @param field The form field to read.
 */
export function uploadedFile(
  req: { files?: Record<string, Express.Multer.File[]> | Express.Multer.File[] },
  field: string,
): Express.Multer.File | undefined {
  return uploadedFiles(req)[field];
}
