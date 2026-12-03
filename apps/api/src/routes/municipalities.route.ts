import type {
  ActionPlanResponse,
  CitizenFeedbackResponse,
  MetricEvidenceResponse,
  MunicipalityGeoResponse,
  MunicipalityListResponse,
  MunicipalityOptionsResponse,
  MunicipalityStatsResponse,
} from '@social-contracts/shared/api-types';
import { Router, type RequestHandler } from 'express';
import { UnauthenticatedError } from '../errors/http-error';
import { citizenFeedbackSchema } from '../feedback/feedback.schemas';
import { forwardFeedback, recordFeedback } from '../feedback/feedback.service';
import { optionalAuth, requireAuth, requireVerified } from '../middleware/require-auth';
import { requireCaptcha } from '../middleware/require-captcha';
import { getActionPlan } from '../municipalities/action-plan.service';
import { listPins } from '../municipalities/geo.service';
import { getMetricEvidence } from '../municipalities/metrics.service';
import {
  geoQuerySchema,
  metricParamsSchema,
  municipalityCodeSchema,
  municipalityListSchema,
  municipalitySlugSchema,
  municipalityStatsQuerySchema,
  statsQuerySchema,
} from '../municipalities/municipalities.schemas';
import {
  findPublishedCodeBySlug,
  getMunicipalityStats,
  listMunicipalities,
  listMunicipalityOptions,
} from '../municipalities/municipalities.service';
import { assertMunicipalityAccess } from '../profile/municipality-access.service';

/**
 * Mounted at `/municipalities`, so this router owns every route under
 * `GET /api/municipalities`, including the per-code detail routes.
 *
 * Express 5 forwards rejected async handlers to the error middleware on its
 * own, so nothing here needs try/catch.
 */
export const municipalitiesRouter: Router = Router();

/**
 * Public. Mounted at `/municipalities`, so this is `GET /api/municipalities`.
 *
 * Without a `year`, each card carries its municipality's own newest score,
 * the one its public profile opens on. Explore is the only caller, and in the
 * register's shared period an upload naming its own dates left the card
 * reading "not yet scored" beside a profile that had a score. Ranks are null
 * in that mode, which Explore never shows; a `year` brings back one shared
 * period and the ranks with it.
 *
 * A minute of caching, not five. Unlike `lookups`, this reflects score
 * data that an admin can publish at any moment, and a stale ranking is more
 * noticeable than a stale dropdown.
 */
municipalitiesRouter.get('/', async (req, res) => {
  const input = municipalityListSchema.parse(req.query);
  const body: MunicipalityListResponse = await listMunicipalities(input, {
    newestPerMunicipality: true,
  });

  res.set('Cache-Control', 'public, max-age=60');
  res.status(200).json(body);
});

/**
 * Pins for the Explore map. Registered above the `:code` routes because
 * Express matches in registration order. Nothing mounted today collides with
 * `/geo`, but a future `GET /:code` would swallow it and the failure would
 * look like a bad demarcation code.
 *
 * Cached for five minutes. Coordinates change roughly never, and the scores
 * layered over them only move when a period is published.
 */
municipalitiesRouter.get('/geo', async (req, res) => {
  const input = geoQuerySchema.parse(req.query);
  const body: MunicipalityGeoResponse = await listPins(input);

  res.set('Cache-Control', 'public, max-age=300');
  res.status(200).json(body);
});

/**
 * The register as dropdown options. Registered above the `:code` routes for
 * the same reason `/geo` is: Express matches in registration order, and a
 * future `GET /:code` would otherwise swallow this and fail as a bad
 * demarcation code.
 *
 * Five minutes, matching `/geo`. Municipality names change when the
 * Demarcation Board redraws boundaries, which is not often.
 */
municipalitiesRouter.get('/options', async (_req, res) => {
  const body: MunicipalityOptionsResponse = await listMunicipalityOptions();

  res.set('Cache-Control', 'public, max-age=300');
  res.status(200).json(body);
});

/**
 * The public profile at `/explore/:slug`, which links by slug.
 *
 * Always the preview, whoever asks, so it takes no session and needs no
 * access check: it can never say more than an anonymous call to
 * `/:code/stats` already does. A signed-in client reads the full page
 * through that route, behind its assignment gate. Folding this into it would
 * mean resolving the slug before the gate and keeping the two in step.
 *
 * Cached publicly for a minute, like the register list: the answer does not
 * vary by caller, which is exactly what `/:code/stats` cannot promise.
 */
municipalitiesRouter.get('/by-slug/:slug/stats', async (req, res) => {
  const { slug } = municipalitySlugSchema.parse(req.params);
  const code = await findPublishedCodeBySlug(slug);
  const body: MunicipalityStatsResponse = await getMunicipalityStats(
    code,
    {},
    'preview',
  );

  res.set('Cache-Control', 'public, max-age=60');
  res.status(200).json(body);
});

/**
 * `optionalAuth`, not `requireAuth`. One route serves both the public
 * profile and the signed-in overview tab: an anonymous visitor gets the
 * preview, a signed-in one gets the full page. Two routes for two shapes of
 * the same page would drift.
 *
 * A signed-in caller also has to have been assigned this municipality, which
 * is the gate and not merely the list: the codes are public and sit in every
 * URL, so narrowing what the dashboard offers and leaving this route open
 * would mean a user assigned one municipality could read any of the other 256
 * from the address bar. An anonymous visitor is unaffected and still gets the
 * preview, because the public site is a different product surface and not
 * something an assignment was ever about.
 *
 * Not cached publicly. The response varies by caller, and a shared cache that
 * cannot see the Authorization header would happily serve one visitor's full
 * page to the next anonymous one.
 *
 * `no-cache` rather than a `max-age`, here and on the two tabs below. It
 * used to be `max-age=60`, and for that minute the browser answered from its
 * own copy without asking: an admin who imported a sheet and opened the
 * dashboard saw the scores from before it. `no-cache` still keeps the copy,
 * it just revalidates it, and Express's ETag turns an unchanged body into a
 * 304.
 *
 * The chart is years or months according to the municipality's own dates,
 * see `loadTrend`, so nothing in the query asks for either.
 */
municipalitiesRouter.get('/:code/stats', optionalAuth, async (req, res) => {
  const { code } = municipalityCodeSchema.parse(req.params);
  const query = municipalityStatsQuerySchema.parse(req.query);

  if (req.auth) {
    await assertMunicipalityAccess(req.auth, code);
  }

  const body: MunicipalityStatsResponse = await getMunicipalityStats(
    code,
    query,
    req.auth ? 'full' : 'preview',
  );

  res.set('Cache-Control', 'private, no-cache');
  res.set('Vary', 'Authorization');
  res.status(200).json(body);
});

/**
 * `requireAuth`, not `optionalAuth`. Unlike the overview, the evidence tab has
 * no public counterpart in the design: there is no preview of a single
 * metric's evidence block, so there is nothing to serve an anonymous caller.
 *
 * `requireVerified` as well, because a signed-in caller is not the same as a
 * confirmed one: registration hands out a working token before anybody has
 * clicked the link.
 *
 * And the third gate this always wanted: the caller has to have been assigned
 * this municipality. Without it, narrowing the dashboard's own list would
 * have left the evidence an analyst wrote readable by anybody with a session
 * and a demarcation code.
 */
municipalitiesRouter.get(
  '/:code/metrics/:metricKey',
  requireAuth,
  requireVerified,
  async (req, res) => {
    const { code, metricKey } = metricParamsSchema.parse(req.params);
    const { year } = statsQuerySchema.parse(req.query);

    // requireAuth guarantees req.auth, but the type stays optional for the
    // routes that use optionalAuth.
    if (!req.auth) {
      throw new UnauthenticatedError();
    }

    await assertMunicipalityAccess(req.auth, code);

    const body: MetricEvidenceResponse = await getMetricEvidence(code, metricKey, year);

    res.set('Cache-Control', 'private, no-cache');
    res.set('Vary', 'Authorization');
    res.status(200).json(body);
  },
);

/**
 * The Action plan tab. Guarded exactly as the evidence tab is, and for the
 * same three reasons: the design has no public version of it, a token minted
 * at registration proves nothing about the address behind it, and a session
 * is not the same as having been assigned this municipality.
 */
municipalitiesRouter.get(
  '/:code/action-plan',
  requireAuth,
  requireVerified,
  async (req, res) => {
    const { code } = municipalityCodeSchema.parse(req.params);
    const { year } = statsQuerySchema.parse(req.query);

    // requireAuth guarantees req.auth, but the type stays optional for the
    // routes that use optionalAuth.
    if (!req.auth) {
      throw new UnauthenticatedError();
    }

    await assertMunicipalityAccess(req.auth, code);

    const body: ActionPlanResponse = await getActionPlan(code, year);

    res.set('Cache-Control', 'private, no-cache');
    res.set('Vary', 'Authorization');
    res.status(200).json(body);
  },
);

/**
 * Refuse a caller who has not been assigned the municipality in the path.
 *
 * Middleware rather than a call in the handler, as on the read routes,
 * because the feedback route has to run it before `requireCaptcha`: a
 * refused caller should not spend a token, and the captcha is middleware.
 *
 * @throws ForbiddenError When the account has not been assigned it.
 */
const requireMunicipalityAccess: RequestHandler = async (req, _res, next) => {
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const { code } = municipalityCodeSchema.parse(req.params);
  await assertMunicipalityAccess(req.auth, code);
  next();
};

/**
 * Citizen feedback about one municipality. Stored first, then forwarded to
 * `CITIZEN_FEEDBACK_EMAIL`.
 *
 * Gated like the other private per-code routes. Feedback carries the author's
 * address as its Reply-To, so an unproved address would let anybody put
 * words in somebody else's inbox under their name. The captcha comes after
 * all three, so a token is only spent on a caller who could have posted
 * anyway.
 *
 * The municipality has to be one the account may open. The form files
 * feedback under the dashboard it sits on and offers no other, and without
 * this gate the code in the path would still be anybody's to edit.
 *
 * A failed or unconfigured send is logged and the answer is still 201. The
 * row exists either way, `emailed_at` says whether it went, and an error here
 * would only make the author submit the same thing again.
 */
municipalitiesRouter.post(
  '/:code/feedback',
  requireAuth,
  requireVerified,
  requireMunicipalityAccess,
  requireCaptcha,
  async (req, res) => {
    if (!req.auth) {
      throw new UnauthenticatedError();
    }

    const { code } = municipalityCodeSchema.parse(req.params);
    const input = citizenFeedbackSchema.parse(req.body);

    const feedback = await recordFeedback(req.auth.userId, code, input);

    try {
      const sent = await forwardFeedback(feedback);
      if (!sent) {
        req.log.warn(
          { feedbackId: feedback.id },
          'CITIZEN_FEEDBACK_EMAIL is not set, feedback stored but not mailed',
        );
      }
    } catch (error) {
      req.log.error({ err: error, feedbackId: feedback.id }, 'Feedback mail failed');
    }

    const body: CitizenFeedbackResponse = {
      id: feedback.id,
      createdAt: feedback.createdAt.toISOString(),
    };

    res.status(201).json(body);
  },
);
