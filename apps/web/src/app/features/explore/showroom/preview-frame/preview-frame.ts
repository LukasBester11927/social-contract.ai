import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/** Whether a frame holds the register's own numbers or a made-up example. */
export type PreviewKind = 'live' | 'sample';

/**
 * The window every showroom preview sits in, with a title bar that says what
 * kind of numbers are inside.
 *
 * The badge is the point of the component. The page shows the register's real
 * figures beside illustrations of screens that only open after sign-in, and a
 * visitor who took an illustrative trend line for a real municipality's
 * history would have been misled by the one page meant to earn their trust.
 * So a `sample` frame always says so, in words, and dims its contents under
 * a fade so the example reads as a glimpse rather than as a result.
 */
@Component({
  selector: 'sc-preview-frame',
  imports: [MatIconModule],
  template: `
    <header class="frame__bar">
      <span class="frame__title">{{ title() }}</span>
      @if (kind() === 'live') {
        <span class="frame__badge frame__badge--live">
          <span class="frame__dot" aria-hidden="true"></span>
          {{ note() || 'Live data' }}
        </span>
      } @else {
        <span class="frame__badge">
          <mat-icon aria-hidden="true">lock</mat-icon>
          {{ note() || 'Illustrative data' }}
        </span>
      }
    </header>

    <div class="frame__body" [class.frame__body--sample]="kind() === 'sample'">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      overflow: hidden;
      height: 100%;
      border: 1px solid var(--sc-line);
      border-radius: var(--sc-radius-lg);
      background: var(--sc-surface);
      box-shadow: var(--sc-shadow-raised);
    }

    .frame__bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.875rem 1.25rem;
      border-bottom: 1px solid var(--sc-line);
      background: var(--sc-surface-muted);
    }

    .frame__title {
      color: var(--sc-ink);
      font: var(--mat-sys-label-large);
      font-weight: 600;
    }

    .frame__badge {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      padding: 0.25rem 0.625rem;
      border-radius: var(--sc-radius-pill);
      background: var(--sc-blue-050);
      color: var(--sc-blue-700);
      font: var(--mat-sys-label-medium);
      font-weight: 500;
      white-space: nowrap;

      .mat-icon {
        width: 0.875rem;
        height: 0.875rem;
        font-size: 0.875rem;
      }
    }

    .frame__badge--live {
      background: var(--sc-tint-green);
      color: var(--sc-success);
    }

    .frame__dot {
      width: 0.5rem;
      height: 0.5rem;
      border-radius: 50%;
      background: currentColor;
    }

    .frame__body {
      position: relative;
      flex: 1;
      padding: 1.5rem;
    }

    .frame__body--sample {
      opacity: 0.7;
      user-select: none;
      mask-image: linear-gradient(to bottom, #000 55%, transparent);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PreviewFrame {
  readonly title = input.required<string>();
  readonly kind = input<PreviewKind>('live');
  /** Replaces the badge's default wording, e.g. "Live data, 2024/25". */
  readonly note = input('');
}
