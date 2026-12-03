import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  TitleStrategy,
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withNavigationErrorHandler,
} from '@angular/router';
import { appRoutes } from './app.routes';
import { apiInterceptor } from './core/api.interceptor';
import { authInterceptor } from './core/auth.interceptor';
import { SeoTitleStrategy } from './core/seo';
import {
  browserReloadEnvironment,
  isMissingChunk,
  reloadIntoNewBuild,
} from './core/stale-build';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Order matters. `apiInterceptor` rewrites the URL onto the API base and
    // turns on credentialed mode; `authInterceptor` then sees the final URL,
    // which is what its check for the session endpoints relies on.
    provideHttpClient(withInterceptors([apiInterceptor, authInterceptor])),
    provideRouter(
      appRoutes,
      withComponentInputBinding(),
      withInMemoryScrolling({
        scrollPositionRestoration: 'top',
        anchorScrolling: 'enabled',
      }),
      // A deploy since this tab loaded has removed the chunk the route needs.
      // See `core/stale-build.ts`.
      withNavigationErrorHandler((failure) => {
        if (isMissingChunk(failure.error)) {
          reloadIntoNewBuild(failure.url, browserReloadEnvironment());
        }
      }),
    ),
    // Sets the description, canonical link and robots tag along with the
    // title. See `core/seo.ts`.
    { provide: TitleStrategy, useExisting: SeoTitleStrategy },
  ],
};
