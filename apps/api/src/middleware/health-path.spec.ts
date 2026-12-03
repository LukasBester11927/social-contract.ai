import { describe, expect, it } from 'vitest';
import { isHealthCheckPath, isLivenessProbePath } from './health-path';

describe('isHealthCheckPath', () => {
  it.each([
    '/api/health',
    '/api/health/',
    '/api/health/live',
    '/api/health/live/',
    '/api/health/live?probe=alb',
  ])('treats %s as a probe', (url) => {
    expect(isHealthCheckPath(url)).toBe(true);
  });

  // The last segment of these is the caller's to choose, which is exactly why
  // a suffix match was a way around the rate limiter and the logger.
  it.each([
    '/api/healthy',
    '/api/health/deep',
    '/api/live',
    '/health',
    '/api/content/pages/health',
    '/api/municipalities/CPT/metrics/health',
    '/api/anything/health/live',
    undefined,
  ])('leaves %s alone', (url) => {
    expect(isHealthCheckPath(url)).toBe(false);
  });
});

describe('isLivenessProbePath', () => {
  it.each(['/api/health/live', '/api/health/live/', '/api/health/live?probe=alb'])(
    'treats %s as the liveness probe',
    (url) => {
      expect(isLivenessProbePath(url)).toBe(true);
    },
  );

  it.each([
    '/api/health',
    '/api/content/pages/health',
    '/api/anything/health/live',
    undefined,
  ])('does not treat %s as the liveness probe', (url) => {
    expect(isLivenessProbePath(url)).toBe(false);
  });
});
