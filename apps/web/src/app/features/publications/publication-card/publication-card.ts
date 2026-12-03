import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import type { PublicationCard as Card } from '@social-contracts/shared/api-types';
import { accessCta } from '../../../core/access-cta';

/**
 * One document in the library.
 *
 * The lock shows here rather than being filtered out of the list: a document
 * nobody can open yet is still advertised, so the title, the abstract and the
 * category render exactly as an unlocked one's do and only the action changes.
 *
 * Two separate things close that lock, and the card does not distinguish
 * between them because a reader cannot act on the difference. Downloading
 * needs an account at all, and a paywalled document needs an entitlement on
 * top. Both arrive as `canDownload: false` from the API, which is the only
 * place either is decided: see `listPublications`.
 */
@Component({
  selector: 'sc-publication-card',
  imports: [DatePipe, MatIconModule, RouterLink],
  templateUrl: './publication-card.html',
  styleUrl: './publication-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicationCardComponent {
  readonly publication = input.required<Card>();

  /**
   * What the locked half of the card offers instead of the file. The document
   * itself is only served to an account that holds it, so the card sends the
   * reader to the portal rather than pretending it can hand over the PDF.
   */
  protected readonly access = accessCta('Open in the portal', 'Log in to download');

  /**
   * Asks for the file. The page owns the request, because it is the page that
   * has somewhere to show an error and something to disable while it waits.
   */
  readonly download = output<string>();

  /** True while the link for this card is being fetched. */
  readonly downloading = input(false);

  protected onDownload(): void {
    this.download.emit(this.publication().slug);
  }
}
