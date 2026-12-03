import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/** What the portal adds, drawn as locked tiles. */
const SECTIONS = [
  {
    icon: 'show_chart',
    title: 'Score history',
    body: 'Every period, beside the provincial and national averages.',
  },
  {
    icon: 'fact_check',
    title: 'Metric evidence',
    body: 'The readings and sources behind every pillar score.',
  },
  { icon: 'flag', title: 'Action plan', body: 'Recovery steps, owners and timelines.' },
] as const;

/**
 * The signed-in sections of a municipality's dashboard, named and locked, under
 * the public profile's pillars.
 *
 * Names only. Nothing here is fetched, because none of it is in the preview
 * response, and a sketch of a chart would read as this municipality's data.
 */
@Component({
  selector: 'sc-portal-sections',
  imports: [MatIconModule],
  template: `
    <h2 class="heading" id="portal-sections-heading">Also in the portal</h2>
    <ul class="grid" aria-labelledby="portal-sections-heading">
      @for (section of sections; track section.title) {
        <li class="tile">
          <span class="badge" aria-hidden="true">
            <mat-icon>{{ section.icon }}</mat-icon>
          </span>
          <div>
            <p class="title">
              {{ section.title }}
              <mat-icon class="lock" aria-label="Locked">lock</mat-icon>
            </p>
            <p class="body">{{ section.body }}</p>
          </div>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }

    .heading {
      margin: 0 0 1rem;
      color: var(--sc-ink);
      font: var(--mat-sys-title-large);
      font-weight: 600;
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
      gap: 1rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .tile {
      display: flex;
      gap: 0.875rem;
      padding: 1.25rem;
      border-radius: var(--sc-radius-md);
      background: var(--sc-surface);
      box-shadow: var(--sc-shadow-card);
    }

    .badge {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 2.5rem;
      height: 2.5rem;
      border-radius: var(--sc-radius-sm);
      background: var(--sc-surface-muted);
      color: var(--sc-blue-600);
    }

    .title {
      display: flex;
      align-items: center;
      gap: 0.375rem;
      margin: 0;
      color: var(--sc-ink);
      font: var(--mat-sys-title-small);
      font-weight: 600;
    }

    .lock {
      width: 1rem;
      height: 1rem;
      color: var(--sc-subtle);
      font-size: 1rem;
    }

    .body {
      margin: 0.25rem 0 0;
      color: var(--sc-body);
      font: var(--mat-sys-body-medium);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortalSections {
  protected readonly sections = SECTIONS;
}
