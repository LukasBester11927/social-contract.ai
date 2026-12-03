import { InjectionToken } from '@angular/core';
import { environment } from '../../environments/environment';

/**
 * Injected rather than imported directly so tests can swap the base URL
 * without touching the environment files.
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => environment.apiBaseUrl,
});
