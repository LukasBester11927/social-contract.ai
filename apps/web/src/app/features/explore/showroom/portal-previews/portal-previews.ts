import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { accessCta } from '../../../../core/access-cta';
import { PreviewFrame } from '../preview-frame/preview-frame';

/** Shape of the action plan sketch: status per row, with no words to read. */
const PLAN_ROWS = [
  { done: true, width: 82 },
  { done: true, width: 64 },
  { done: false, width: 74 },
  { done: false, width: 56 },
];

/**
 * Glimpses of the three screens that only open inside the portal: score
 * history, evidence and the action plan.
 *
 * The first two are screenshots of the real screens over an invented
 * "Municipality X", and the action plan is a sketch with no words to read.
 * None of it is any real municipality's data, because the API does not hand
 * an anonymous visitor any of the three and the page must not pretend
 * otherwise; the frame's "Illustrative data" badge says so. This replaced the
 * Analytics Portal band and its empty screenshot frame; the three promises it
 * carried are the captions here.
 */
@Component({
  selector: 'sc-portal-previews',
  imports: [MatIconModule, PreviewFrame, RouterLink],
  templateUrl: './portal-previews.html',
  styleUrl: './portal-previews.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortalPreviews {
  protected readonly planRows = PLAN_ROWS;
  protected readonly access = accessCta('Open the portal', 'Log in to unlock');
}
