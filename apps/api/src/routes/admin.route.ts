import type {
  AdminInvitationListResponse,
  AdminInvitationRecord,
  AdminMunicipalityCreateResponse,
  AdminMunicipalityListResponse,
  AdminMunicipalityRecord,
  AdminPublicationListResponse,
  AdminPublicationRecord,
  AdminUserListResponse,
  AdminUserRecord,
  EnquiryListResponse,
  EnquiryRecord,
  InvitationRecord,
  MediaAssetRecord,
  MetricImportResponse,
} from '@social-contracts/shared/api-types';
import { Router } from 'express';
import {
  enquiryIdSchema,
  enquiryListSchema,
  enquiryUpdateSchema,
} from '../admin/enquiries.schemas';
import { listEnquiries, updateEnquiry } from '../admin/enquiries.service';
import {
  invitationIdSchema,
  invitationListSchema,
  userIdSchema,
  userListSchema,
  userUpdateSchema,
} from '../admin/users.schemas';
import { findUser, listUsers, updateUser } from '../admin/users.service';
import { createInvitationSchema } from '../auth/auth.schemas';
import {
  createInvitation,
  listInvitations,
  resendInvitation,
  revokeInvitation,
} from '../auth/invitation.service';
import { sendAdminPasswordReset } from '../auth/password-reset.service';
import { BadRequestError, UnauthenticatedError } from '../errors/http-error';
import { metricImportBodySchema } from '../imports/metric-import.schemas';
import { importMetricValues } from '../imports/metric-import.service';
import { mediaIdSchema, mediaUploadSchema } from '../media/media.schemas';
import { assetUrl, deleteAsset, storeAsset } from '../media/media.service';
import { requireAuth, requireRole, requireVerified } from '../middleware/require-auth';
import {
  DOCUMENT_EXTENSIONS,
  IMAGE_EXTENSIONS,
  MAX_IMAGE_BYTES,
  MAX_MEDIA_UPLOAD_BYTES,
  MAX_UPLOAD_BYTES,
  MEDIA_EXTENSIONS,
  SPREADSHEET_EXTENSIONS,
  mediaContentType,
  multiUpload,
  singleUpload,
  uploadedFile,
} from '../middleware/upload';
import {
  adminMunicipalityListSchema,
  municipalityCreateSchema,
  municipalityIdSchema,
  municipalityUpdateSchema,
} from '../municipalities/admin-municipalities.schemas';
import {
  createMunicipality,
  deleteMunicipality,
  findAdminMunicipality,
  listAdminMunicipalities,
  updateMunicipality,
} from '../municipalities/admin-municipalities.service';
import { municipalityCodeSchema } from '../municipalities/municipalities.schemas';
import {
  adminPublicationListSchema,
  publicationCreateSchema,
  publicationIdSchema,
  publicationUpdateSchema,
} from '../publications/admin-publications.schemas';
import {
  createPublication,
  deletePublication,
  findAdminPublication,
  listAdminPublications,
  updatePublication,
} from '../publications/admin-publications.service';

/**
 * Mounted at `/admin`. Everything under here needs a confirmed address and an
 * admin.
 *
 * The guards are applied once to the whole router rather than route by route.
 * A new admin route added below inherits them, which is the safer default:
 * the failure mode of forgetting a guard is an open endpoint.
 *
 * This used to admit an analyst, with the routes that needed more asking for
 * it themselves. There are two roles now, so the router gate is the real one
 * and the per-route `requireRole('admin')` calls below are redundant. They
 * are kept deliberately: each marks a route that is admin-only on its own
 * merits rather than by inheritance, so lowering this line again cannot
 * quietly open the user directory, the metric import and the publication
 * delete along with the rest.
 */
export const adminRouter: Router = Router();

adminRouter.use(requireAuth, requireVerified, requireRole('admin'));

/**
 * The two files a publication carries: the PDF everyone downloads and the
 * cover the library card shows.
 *
 * Separate ceilings, because a report and a thumbnail are not the same kind
 * of thing and one limit for both would let a 25MB "thumbnail" through.
 */
const publicationUpload = multiUpload([
  { name: 'file', extensions: DOCUMENT_EXTENSIONS, maxBytes: MAX_MEDIA_UPLOAD_BYTES },
  { name: 'cover', extensions: IMAGE_EXTENSIONS, maxBytes: MAX_IMAGE_BYTES },
]);

/**
 * The contact queue. Until this existed, submissions landed in the table and
 * nothing could read them.
 */
adminRouter.get('/enquiries', async (req, res) => {
  const input = enquiryListSchema.parse(req.query);
  const body: EnquiryListResponse = await listEnquiries(input);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

adminRouter.patch('/enquiries/:id', async (req, res) => {
  const { id } = enquiryIdSchema.parse(req.params);
  const input = enquiryUpdateSchema.parse(req.body);

  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const body: EnquiryRecord = await updateEnquiry(id, input, req.auth.userId);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * The user directory.
 *
 * Admin-only on its own merits, not only by inheritance: who holds an account
 * and at what level is not part of working the enquiry queue, which is the
 * job the second role existed for.
 *
 * Filters are `role` (comma separated), `status` (`active` or `disabled`) and
 * `search`, which matches an address or a display name. Newest first, because
 * the account somebody is asking about is usually the one that just appeared.
 */
adminRouter.get('/users', requireRole('admin'), async (req, res) => {
  const input = userListSchema.parse(req.query);
  const body: AdminUserListResponse = await listUsers(input);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

adminRouter.get('/users/:id', requireRole('admin'), async (req, res) => {
  const { id } = userIdSchema.parse(req.params);
  const body: AdminUserRecord = await findUser(id);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Change a role, suspend an account or restore one: `{ role?, disabled? }`.
 *
 * There is no DELETE to go with it. `users.disabled_at` exists precisely so
 * that an account can be stopped without taking the audit trail that
 * references it away, and a row nobody can sign in to is what "removed"
 * honestly means here.
 *
 * An admin cannot aim either change at themselves, which is also what keeps
 * the last admin account from being demoted or suspended by accident.
 */
adminRouter.patch('/users/:id', requireRole('admin'), async (req, res) => {
  const { id } = userIdSchema.parse(req.params);
  const input = userUpdateSchema.parse(req.body);

  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const body: AdminUserRecord = await updateUser(id, input, req.auth.userId);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Mail somebody a link to choose a new password. 202 and no body.
 *
 * Admin-only on its own merits, like the rest of the directory. The admin
 * sends the link and never sees it, so this hands nobody a password but the
 * account holder; their current one keeps working until the link is used.
 * A suspended account is a 409, and a failed send is a 500 the admin sees,
 * unlike the self-service form, because here somebody is waiting to be told
 * whether it went.
 */
adminRouter.post(
  '/users/:id/password-reset',
  requireRole('admin'),
  async (req, res) => {
    const { id } = userIdSchema.parse(req.params);

    // requireAuth guarantees req.auth, but the type stays optional for the
    // routes that use optionalAuth.
    if (!req.auth) {
      throw new UnauthenticatedError();
    }

    await sendAdminPasswordReset(id, req.auth.userId, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.status(202).send();
  },
);

/**
 * Create a user by inviting them.
 *
 * `{ email, role? }` in, a 201 and the stored invitation out, and a link in
 * the invitee's inbox that lets them set their own password and finish the
 * usual registration details. `role` defaults to `user`.
 *
 * Admin-only on its own merits, not only by inheritance. Handing out
 * accounts, an `admin` one included, is the most consequential thing this API
 * can be asked to do.
 *
 * The response deliberately carries no token. An admin who could read the
 * link could set the invitee's password, which would undo the point of the
 * whole flow.
 */
adminRouter.post('/invitations', requireRole('admin'), async (req, res) => {
  const input = createInvitationSchema.parse(req.body);

  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const body: InvitationRecord = await createInvitation(input, req.auth.userId, {
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });

  res.set('Cache-Control', 'no-store');
  res.status(201).json(body);
});

/**
 * The invitations nobody has accepted yet: pending, expired and revoked, the
 * newest per address, for the directory's Invitations tab.
 *
 * Filters: `status` (one of the three), `role` (comma separated) and
 * `search` (the address), paged like the user list.
 */
adminRouter.get('/invitations', requireRole('admin'), async (req, res) => {
  const input = invitationListSchema.parse(req.query);
  const body: AdminInvitationListResponse = await listInvitations(input);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Mail a fresh link for an invitation, good for another `INVITATION_TTL`,
 * and kill the one sent before it. Also how a revoked invitation is put back.
 */
adminRouter.post('/invitations/:id/resend', requireRole('admin'), async (req, res) => {
  const { id } = invitationIdSchema.parse(req.params);

  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const body: AdminInvitationRecord = await resendInvitation(id, req.auth.userId, {
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Withdraw a pending invitation. A POST to an action rather than a DELETE,
 * because the row stays, marked revoked, for the audit trail and the tab.
 */
adminRouter.post('/invitations/:id/revoke', requireRole('admin'), async (req, res) => {
  const { id } = invitationIdSchema.parse(req.params);

  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const body: AdminInvitationRecord = await revokeInvitation(id, req.auth.userId, {
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * The register, as its administrators see it.
 *
 * Separate from `GET /municipalities` for the reason the publication lists
 * are separate: that one serves published rows to anonymous visitors and is
 * the public register, while this one serves the drafts as well and is where
 * a municipality is put together before anybody sees it.
 *
 * Filters: `search` (name or demarcation code), `province` and `type` (both
 * comma separated), and `status`, which is `published` or `draft`.
 * Alphabetical, unlike the user directory and the publication library: this
 * screen is opened with a municipality in mind rather than with a question
 * about whatever just appeared.
 */
adminRouter.get('/municipalities', async (req, res) => {
  const input = adminMunicipalityListSchema.parse(req.query);
  const body: AdminMunicipalityListResponse = await listAdminMunicipalities(input);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * One municipality.
 *
 * Addressed by `id` rather than by the demarcation code the public routes
 * use, matching the user directory and the publication library. The code is
 * the register's own identifier and belongs in the record; a management URL
 * is about a row.
 */
adminRouter.get('/municipalities/:id', async (req, res) => {
  const { id } = municipalityIdSchema.parse(req.params);
  const body: AdminMunicipalityRecord = await findAdminMunicipality(id);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Add a municipality to the register, with its first year of readings if
 * they are ready.
 *
 * `multipart/form-data`, with the optional spreadsheet in `data` and the
 * period it covers in `periodStart` and `periodEnd`. Multipart rather than JSON for the reason the
 * publication create is: the alternative is "create the row, then upload to
 * it", and the second request is the one that never arrives.
 *
 * Unlike a publication's PDF the file really is optional. A municipality is
 * a register entry first and a dashboard second, and the demarcation details
 * are often known months before anybody has numbers for the place.
 *
 * `name`, `demarcationCode`, `province` and `type` are required. The row is
 * created unpublished unless `isPublished` says otherwise, so a half-filled
 * entry is never on the public register.
 *
 * 201 with `{ municipality, import }`. `import` is null when no file came
 * with the request, and otherwise carries the same verdict the standalone
 * import endpoint returns, `rejected` included: the municipality is created
 * either way, and a file whose rows are wrong is corrected and sent again
 * rather than costing somebody the form they just filled in.
 */
adminRouter.post(
  '/municipalities',
  singleUpload('data', {
    extensions: SPREADSHEET_EXTENSIONS,
    maxBytes: MAX_UPLOAD_BYTES,
  }),
  async (req, res) => {
    const input = municipalityCreateSchema.parse(req.body);

    // Zod cannot see the file, so the pair is checked here. Without a period
    // the importer would have to guess which dates the readings cover,
    // which is the one mistake that is not visible afterwards.
    if (req.file && !input.periodStart) {
      throw new BadRequestError('Give the start and end dates the spreadsheet covers');
    }

    // requireAuth guarantees req.auth, but the type stays optional for the
    // routes that use optionalAuth.
    if (!req.auth) {
      throw new UnauthenticatedError();
    }

    const body: AdminMunicipalityCreateResponse = await createMunicipality(
      input,
      req.file,
      req.auth.userId,
    );

    res.set('Cache-Control', 'no-store');
    res.status(201).json(body);
  },
);

/**
 * Change a municipality's details, or take it on and off the public
 * register with `isPublished`.
 *
 * JSON, not multipart, because no file comes with it: uploading readings for
 * a municipality that already exists is the import route below, which
 * answers with a row-by-row verdict this has no room for.
 *
 * Every field is optional and at least one has to be present, for the reason
 * the publication PATCH says so: a request that silently does nothing and
 * answers 200 is how a client with a typo in a field name goes unnoticed.
 * Most fields take null to clear them.
 *
 * `demarcationCode` and `slug` are not accepted. Both are public
 * identifiers, and a link already handed out has to keep working.
 */
adminRouter.patch('/municipalities/:id', async (req, res) => {
  const { id } = municipalityIdSchema.parse(req.params);
  const input = municipalityUpdateSchema.parse(req.body);

  const changed = Object.values(input).some((value) => value !== undefined);
  if (!changed) {
    throw new BadRequestError(
      'Send a field to change. Readings go through /municipalities/:code/metrics/import.',
    );
  }

  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const body: AdminMunicipalityRecord = await updateMunicipality(
    id,
    input,
    req.auth.userId,
  );

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Remove a municipality that should never have been created.
 *
 * The narrow case, as `DELETE /admin/publications/:id` is: a code typed
 * wrong, a duplicate, a test row. Withdrawing one that has carried data is
 * `PATCH { isPublished: false }`, which takes it off the public register and
 * out of every dashboard while the readings and the scores stay.
 *
 * 409 when anything at all references the row, naming what. Every reference
 * either cascades through `index_scope` or nulls, so without that guard this
 * would take a year of readings, the scores computed from them and the
 * record of who bought access with it, and answer 204.
 *
 * 204, because there is nothing left to describe.
 */
adminRouter.delete('/municipalities/:id', requireRole('admin'), async (req, res) => {
  const { id } = municipalityIdSchema.parse(req.params);

  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  await deleteMunicipality(id, req.auth.userId);

  res.set('Cache-Control', 'no-store');
  res.status(204).send();
});

/**
 * Upload a spreadsheet of metric readings for one municipality.
 *
 * `multipart/form-data` with the file in `file` and the first and last day
 * it covers in `periodStart` and `periodEnd`. An upload whose dates overlap
 * one already applied for this municipality replaces it; the replaced rows
 * are kept, marked superseded, and the response lists their periods. Both `.xlsx` and `.csv` are read; the columns and the
 * aliases accepted for them are in
 * `libs/shared/api-types/src/lib/metric-import.ts`.
 *
 * Admin-only on its own merits, not only by inheritance. Reading the enquiry
 * queue is clerical; overwriting a municipality's published readings is not,
 * and until there is a screen that shows what an import changed, the narrower
 * gate is the right default. If a content role comes back, this is not one of
 * the routes it should get.
 *
 * `requireRole` sits in front of the upload so a caller who may not import
 * never gets their file read into memory.
 *
 * Answers 200 for a rejected file as well as an applied one. The request
 * succeeded either way, and the verdict, the import id and the row-by-row
 * complaints are the payload: `ApiErrorBody` carries `Record<string,
 * string[]>`, which cannot say which row failed and why in a form a screen
 * can group.
 */
adminRouter.post(
  '/municipalities/:code/metrics/import',
  requireRole('admin'),
  singleUpload('file'),
  async (req, res) => {
    const { code } = municipalityCodeSchema.parse(req.params);
    const { periodStart, periodEnd } = metricImportBodySchema.parse(req.body);

    if (!req.file) {
      throw new BadRequestError('Attach the spreadsheet as the "file" field');
    }

    // requireAuth guarantees req.auth, but the type stays optional for the
    // routes that use optionalAuth.
    if (!req.auth) {
      throw new UnauthenticatedError();
    }

    const body: MetricImportResponse = await importMetricValues({
      code,
      period: { start: periodStart, end: periodEnd },
      file: req.file,
      userId: req.auth.userId,
    });

    res.set('Cache-Control', 'no-store');
    res.status(200).json(body);
  },
);

/**
 * Put a file in the bucket and write the row that names it.
 *
 * `multipart/form-data`: the bytes in `file`, and `folder`, `visibility` and
 * an optional `altText` alongside. The response carries a URL rather than the
 * key, which is what every other endpoint returns for an asset.
 *
 * Admin rather than the analyst this router settles for. A public upload is
 * served unsigned from the CDN origin under our own name, and that is not a
 * clerical act: the reason `.svg` is refused a few files away is the same
 * reason this gate is where it is.
 *
 * Two steps and no transaction across them, so a failed insert leaves an
 * object nothing points at. `storeAsset` deletes it on the way out; see the
 * note there for why the order is bytes first.
 */
adminRouter.post(
  '/media',
  requireRole('admin'),
  singleUpload('file', {
    extensions: MEDIA_EXTENSIONS,
    maxBytes: MAX_MEDIA_UPLOAD_BYTES,
  }),
  async (req, res) => {
    const input = mediaUploadSchema.parse(req.body);

    if (!req.file) {
      throw new BadRequestError('Attach the file as the "file" field');
    }

    // requireAuth guarantees req.auth, but the type stays optional for the
    // routes that use optionalAuth.
    if (!req.auth) {
      throw new UnauthenticatedError();
    }

    const asset = await storeAsset({
      buffer: req.file.buffer,
      filename: req.file.originalname,
      // From the extension, never from the browser's Content-Type: the object
      // is served back under whatever type it was stored with.
      mimeType: mediaContentType(req.file.originalname),
      visibility: input.visibility,
      folder: input.folder,
      altText: input.altText ?? null,
      uploadedByUserId: req.auth.userId,
    });

    const body: MediaAssetRecord = {
      id: asset.id,
      url: await assetUrl(asset),
      filename: asset.filename,
      mimeType: asset.mimeType,
      byteSize: asset.byteSize,
      visibility: asset.visibility as MediaAssetRecord['visibility'],
      altText: asset.altText,
      createdAt: asset.createdAt.toISOString(),
    };

    res.set('Cache-Control', 'no-store');
    res.status(201).json(body);
  },
);

/**
 * Delete a file: the row, then the object.
 *
 * Unlike `/admin/users`, where the absence of a DELETE is the design, a file
 * genuinely can be removed. What stops that taking a live page down with it is
 * `chk_publication_published`: every reference is `ON DELETE SET NULL`, so
 * deleting a published report's file would leave it published with nothing to
 * download, and the constraint refuses the delete instead.
 *
 * @returns 204 and no body.
 */
adminRouter.delete('/media/:id', requireRole('admin'), async (req, res) => {
  const { id } = mediaIdSchema.parse(req.params);

  await deleteAsset(id);

  res.set('Cache-Control', 'no-store');
  res.status(204).send();
});

/**
 * The report library, as its editors see it.
 *
 * Separate from `GET /publications` rather than a flag on it. The public list
 * serves published documents to anonymous visitors and gates `fileKey` behind
 * an entitlement; this one serves drafts and archived rows to staff and gates
 * nothing. Folding the two together would put the paywall and the editing
 * surface in one function, and the bug that eventually ships from that is a
 * draft on the public site.
 *
 * Admin, like everything else here. This route and the enquiry queue were
 * the whole of the analyst role's working surface: filing reports is a
 * content job rather than an administrative one, and unlike the user
 * directory or the metric import the worst outcome of a mistake is a document
 * in the wrong category. They are the two routes a content role would take
 * back first.
 *
 * Filters: `search` (title, abstract or slug), `status` and `type` (both
 * comma separated), `category` and `scope`. Newest created first.
 */
adminRouter.get('/publications', async (req, res) => {
  const input = adminPublicationListSchema.parse(req.query);
  const body: AdminPublicationListResponse = await listAdminPublications(input);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

adminRouter.get('/publications/:id', async (req, res) => {
  const { id } = publicationIdSchema.parse(req.params);
  const body: AdminPublicationRecord = await findAdminPublication(id);

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Create a document: `multipart/form-data`, the PDF in `file`.
 *
 * Multipart rather than JSON because the file comes with it, and a two-step
 * "create the row, then upload to it" leaves a publication with nothing to
 * download whenever the second request never arrives.
 *
 * `title` is the only required field. Everything else defaults to something
 * safe: `draft`, type `report`, no theme, not paywalled. Publishing straight
 * away works, but needs `publishedOn` with it.
 *
 * 201 with the stored document, read back through the same projection the
 * list uses. Two shapes for one resource is how clients end up with two
 * parsers.
 */
adminRouter.post('/publications', publicationUpload, async (req, res) => {
  const input = publicationCreateSchema.parse(req.body);
  const file = uploadedFile(req, 'file');

  if (!file) {
    throw new BadRequestError('Attach the PDF as the "file" field');
  }

  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const body: AdminPublicationRecord = await createPublication(
    input,
    file,
    uploadedFile(req, 'cover'),
    req.auth.userId,
  );

  res.set('Cache-Control', 'no-store');
  res.status(201).json(body);
});

/**
 * Change a document, and optionally replace its PDF.
 *
 * Also multipart, so correcting a title and swapping the file are the same
 * request rather than two endpoints that can half-succeed.
 *
 * Every field is optional, and at least one of them or a new file has to be
 * present: a PATCH that silently does nothing and answers 200 is how a client
 * with a typo in its field name goes unnoticed. `abstract`, `category`,
 * `publishedOn`, `year` and `scope` take an empty value to clear them, which
 * is the only null a form encoding has.
 *
 * There is no DELETE. `entitlement` and `product` both reference
 * `publication.id` and the entitlement reference cascades, so removing a row
 * would take the record of who bought it with it. `status=archived` is what
 * withdrawing a document means here, exactly as `disabled_at` is for an
 * account.
 */
adminRouter.patch('/publications/:id', publicationUpload, async (req, res) => {
  const { id } = publicationIdSchema.parse(req.params);
  const input = publicationUpdateSchema.parse(req.body);
  const files = {
    file: uploadedFile(req, 'file'),
    cover: uploadedFile(req, 'cover'),
  };

  const changed = Object.values(input).some((value) => value !== undefined);
  if (!changed && !files.file && !files.cover) {
    throw new BadRequestError('Send a field to change, or a replacement file');
  }

  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const body: AdminPublicationRecord = await updatePublication(
    id,
    input,
    files,
    req.auth.userId,
  );

  res.set('Cache-Control', 'no-store');
  res.status(200).json(body);
});

/**
 * Delete a document, its assets and its stored bytes.
 *
 * Admin-only on its own merits, not only by inheritance. Every other
 * operation here is recoverable: a wrong category is a PATCH away and an
 * archive can be un-archived. This one is not, so it stays beside the user
 * directory and the metric import whatever happens to the roles above it.
 *
 * A real delete, and `PATCH status=archived` is still the right answer for
 * withdrawing something that was ever live. This is for the other case: a
 * draft uploaded by mistake, a duplicate, a test row.
 *
 * 409 when an `entitlement` or a `product` references the document.
 * `entitlement.publication_id` cascades, so deleting one somebody holds
 * access to would delete the record that they hold it: no error and no
 * trace. The conflict says to archive instead, which is what the caller
 * wanted in that case anyway.
 *
 * 204, because there is nothing left to describe.
 */
adminRouter.delete('/publications/:id', requireRole('admin'), async (req, res) => {
  const { id } = publicationIdSchema.parse(req.params);

  // requireAuth guarantees req.auth, but the type stays optional for the
  // routes that use optionalAuth.
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  await deletePublication(id, req.auth.userId);

  res.set('Cache-Control', 'no-store');
  res.status(204).send();
});
