export type HealthStatus = 'ok' | 'degraded';

export interface HealthCheck {
  status: HealthStatus;
  /** Round-trip time of the check in milliseconds. */
  latencyMs: number;
  message?: string;
}

export interface HealthResponse {
  status: HealthStatus;
  version: string;
  /** ISO-8601 timestamp of when the response was produced. */
  timestamp: string;
  /** Process uptime in seconds. */
  uptimeSeconds: number;
  checks: {
    database: HealthCheck;
  };
}
