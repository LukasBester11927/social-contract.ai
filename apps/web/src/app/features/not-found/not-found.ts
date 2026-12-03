import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'sc-not-found',
  imports: [MatButtonModule, RouterLink],
  template: `
    <section class="not-found">
      <h1>Page not found</h1>
      <p>That page does not exist, or has moved.</p>
      <a mat-flat-button routerLink="/">Back to the home page</a>
    </section>
  `,
  styles: `
    .not-found {
      max-width: 32rem;
      margin-inline: auto;
      padding: 6rem 1.5rem;
      text-align: center;
    }

    h1 {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-headline-medium);
    }

    p {
      margin: 0 0 2rem;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFound {}
