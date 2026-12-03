import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { AdminPublicationsService } from '../../../core/admin-publications.service';

/**
 * A thumbnail for an image the browser is not allowed to fetch by itself.
 *
 * The admin asset routes are staff only and answer 401 without the bearer
 * token, which an `<img src>` never sends: it does not go through
 * `HttpClient`, and that is where `authInterceptor` puts the token. So the
 * bytes are fetched here and handed to the `<img>` as an object URL.
 *
 * Its own component rather than a map of URLs on the table, because the
 * object URL has to be revoked when the row goes away. Tying its lifetime to
 * a component means the framework says when that is, instead of the table
 * tracking which rows it has already fetched and which it has since dropped.
 *
 * Falls back to a placeholder on any failure. A cover is decoration on this
 * screen, and a broken image icon in a table row says nothing useful about a
 * document whose file is fine.
 */
@Component({
  selector: 'sc-asset-image',
  imports: [MatIconModule],
  template: `
    @if (objectUrl(); as src) {
      <img [src]="src" [alt]="alt()" />
    } @else {
      <span class="asset-image__none" aria-hidden="true">
        <mat-icon>description</mat-icon>
      </span>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    img,
    .asset-image__none {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .asset-image__none {
      display: grid;
      place-items: center;
      color: var(--sc-subtle);
    }

    .mat-icon {
      width: 1.25rem;
      height: 1.25rem;
      font-size: 1.25rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssetImage {
  /** The asset's `url` as the record carries it, or null when there is none. */
  readonly url = input<string | null>(null);
  readonly alt = input('');

  private readonly publications = inject(AdminPublicationsService);

  protected readonly objectUrl = signal<string | null>(null);

  constructor() {
    // Refetches whenever the url input changes, and revokes the previous one
    // on the way. `onCleanup` also runs on destroy, which is what keeps a
    // scrolled-past row from leaking its blob.
    effect((onCleanup) => {
      const url = this.url();
      let revoked = false;

      if (!url) {
        this.objectUrl.set(null);
        return;
      }

      void this.publications
        .asset(url)
        .then((blob) => {
          if (revoked) {
            return;
          }
          this.objectUrl.set(URL.createObjectURL(blob));
        })
        .catch(() => this.objectUrl.set(null));

      onCleanup(() => {
        revoked = true;
        const current = this.objectUrl();
        if (current) {
          URL.revokeObjectURL(current);
        }
      });
    });

    inject(DestroyRef).onDestroy(() => {
      const current = this.objectUrl();
      if (current) {
        URL.revokeObjectURL(current);
      }
    });
  }
}
