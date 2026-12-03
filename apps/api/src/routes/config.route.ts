import type { ClientConfig } from '@social-contracts/shared/api-types';
import { Router } from 'express';
import { env } from '../config/env';

/** Mounted bare, so this router owns `GET /api/config`. */
export const configRouter: Router = Router();

/**
 * Public, for the same reason `/lookups` is: the answer is the same for
 * everybody. Cached for five minutes, which is how long a rotated site key
 * takes to reach a visitor who already has the page open.
 */
configRouter.get('/config', (_req, res) => {
  const body: ClientConfig = {
    recaptchaSiteKey: env().RECAPTCHA_SITE_KEY ?? null,
  };

  res.set('Cache-Control', 'public, max-age=300');
  res.status(200).json(body);
});
