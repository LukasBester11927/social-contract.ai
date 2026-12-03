import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { logger } from '../config/logger';
import { isHealthCheckPath } from './health-path';

/** What an id from upstream may look like: a UUID, a trace id, nothing more. */
const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * The inbound `x-request-id`, if it is one worth keeping.
 *
 * Honouring a proxy's id keeps a trace intact across hops, but the header is
 * written by whoever sent the request, and it goes back out in the response
 * and onto every log line the request writes. Taken verbatim, any caller
 * could hang kilobytes of text of their choosing off each of those lines,
 * which is billed by the gigabyte on AWS and is what somebody reading the
 * logs during an incident has to wade through. Anything that is not shaped
 * like an id is replaced.
 *
 * @param inbound The raw header; only the first of a repeated header is read.
 * @returns The id to keep, or undefined when a fresh one should be generated.
 */
export function acceptedRequestId(
  inbound: string | string[] | undefined,
): string | undefined {
  const value = Array.isArray(inbound) ? inbound[0] : inbound;

  return value !== undefined && REQUEST_ID.test(value) ? value : undefined;
}

/**
 * Attaches `req.log` and echoes an `x-request-id` header so a client-reported
 * error can be traced straight to a log line. An inbound `x-request-id` is
 * honoured when it looks like an id, which keeps traces intact behind a proxy.
 */
export const requestLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const id = acceptedRequestId(req.headers['x-request-id']) ?? randomUUID();
    res.setHeader('x-request-id', id);
    return id;
  },
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  autoLogging: {
    // The Docker healthcheck and the load balancer poll every few seconds;
    // logging them drowns real traffic and, on AWS, is billed by the gigabyte.
    ignore: (req) => isHealthCheckPath(req.url),
  },
});
