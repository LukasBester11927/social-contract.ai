import type {
  MunicipalityListResponse,
  UserProfileResponse,
} from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { UnauthenticatedError } from '../errors/http-error';
import { requireAuth, requireVerified } from '../middleware/require-auth';
import { listAccessibleMunicipalities } from '../profile/municipality-access.service';
import {
  dashboardMunicipalitiesSchema,
  userProfileSchema,
} from '../profile/profile.schemas';
import { findProfile, saveProfile } from '../profile/profile.service';

/**
 * The caller's own data: the onboarding profile and, below, which
 * municipalities they may see a dashboard for. Mounted under `/profile`,
 * every route authenticated.
 *
 * There is no `:userId` anywhere: the subject is always the bearer of the
 * token. An endpoint that took an id in the path would need an authorisation
 * check on every call, and the one that got forgotten would be a way to read
 * or overwrite somebody else's answers.
 */
export const profileRouter: Router = Router();

profileRouter.use(requireAuth, requireVerified);

profileRouter.get('/me', async (req, res) => {
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  // 200 with null rather than 404. "This account has not filled the form in"
  // is a normal answer to a question that was asked correctly.
  res.status(200).json(await findProfile(req.auth.userId));
});

profileRouter.put('/me', async (req, res) => {
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const input = userProfileSchema.parse(req.body);
  const body: UserProfileResponse = await saveProfile(req.auth.userId, input);

  res.status(200).json(body);
});

/**
 * The dashboard's own municipalities: the ones this account has been
 * assigned, see {@link listAccessibleMunicipalities}.
 *
 * `private` and `Vary: Authorization` are load bearing rather than decorative
 * now. Two accounts sending the same URL get different rows, so a shared
 * cache that could not see the header would serve one user's municipalities
 * to the next.
 *
 * `no-cache` for the reason the stats route gives: with a `max-age` a
 * municipality an admin had just created or assigned stayed missing from
 * the picker and the sidenav until the browser's copy ran out.
 *
 * `year` matches the parameter `/municipalities/:code/stats` takes, so the
 * switcher's badges and the dashboard behind them read the same period. A
 * label that is not a published period is a 404 out of `resolvePeriod`, not a
 * silent fall back to the latest one, which would answer a question nobody
 * asked.
 *
 * `sort`, `page` and `pageSize` are how the route serves its two callers from
 * one place: the picker asks for a ranked page at a time, the sidenav sends
 * none of them and gets the register whole in name order. See
 * `dashboardMunicipalitiesSchema` for why the paging pair has no default.
 * `search`, `type`, `province` and `band` are the picker's filter row and
 * follow the public register's rules exactly, one-letter 422 included.
 */
profileRouter.get('/municipalities', async (req, res) => {
  if (!req.auth) {
    throw new UnauthenticatedError();
  }

  const input = dashboardMunicipalitiesSchema.parse(req.query);
  const body: MunicipalityListResponse = await listAccessibleMunicipalities(
    input,
    req.auth,
  );

  res.set('Cache-Control', 'private, no-cache');
  res.set('Vary', 'Authorization');
  res.status(200).json(body);
});
