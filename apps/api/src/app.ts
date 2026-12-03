import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { createRateLimiter } from './middleware/rate-limit';
import { requestLogger } from './middleware/request-logger';
import { robotsHeader } from './middleware/robots';
import { createApiRouter } from './routes';

/**
 * Builds the Express app without binding a port, so tests can drive it through
 * supertest and `main.ts` stays a thin listener.
 */
export function createApp(): Express {
  const app = express();
  const config = env();

  // Configuration, not a constant: `req.ip` is only as trustworthy as the
  // number of proxies actually in front of the process, and it is what the
  // rate limiter counts and the audit rows record. Defaults to trusting
  // nothing, so a direct deployment cannot be told its own client addresses.
  app.set('trust proxy', config.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(requestLogger);
  app.use(helmet());
  app.use(robotsHeader());
  app.use(
    cors({
      origin: config.CORS_ORIGINS,
      // Required for the refresh-token cookie to travel cross-origin.
      credentials: true,
    }),
  );
  // Ahead of the body parsers on purpose: a refused request should not have
  // cost us a megabyte of JSON parsing first. CORS stays in front of it so a
  // preflight is answered rather than counted, and the logger in front of
  // that so a 429 still gets a request id.
  app.use(createRateLimiter());

  app.use(compression());
  // JSON, plus multer on the routes that take a file. No urlencoded parser,
  // on purpose: nothing here accepts a form post, and a urlencoded form is a
  // request any page can make a browser send without a CORS preflight. With
  // the parser mounted, a form on any site could post an address and a
  // password to /auth/login and sign the visitor's browser into an account of
  // its choosing.
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use(config.API_PREFIX, createApiRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
