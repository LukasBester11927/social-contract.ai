import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { API_BASE_URL } from './api-base-url.token';

/**
 * Rewrites relative URLs onto the API base and opts every API call into
 * credentialed mode, which is what carries the httpOnly refresh cookie.
 *
 * Registered first, ahead of `authInterceptor`: that one decides whether a
 * request is a session endpoint by looking at the URL, so it has to see the
 * rewritten one.
 */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  if (/^https?:\/\//i.test(req.url)) {
    return next(req);
  }

  const baseUrl = inject(API_BASE_URL);
  const path = req.url.startsWith('/') ? req.url : `/${req.url}`;

  return next(
    req.clone({
      url: `${baseUrl}${path}`,
      withCredentials: true,
    }),
  );
};
