import { pino } from 'pino';
import { env } from './env';

const isDevelopment = env().NODE_ENV === 'development';

export const logger = pino({
  level: env().LOG_LEVEL,
  transport: isDevelopment
    ? {
        target: 'pino-pretty',
        options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
      }
    : undefined,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.refreshToken',
      '*.accessToken',
    ],
    censor: '[redacted]',
  },
});

export type Logger = typeof logger;
