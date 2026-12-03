import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { BrandText } from '../../../layout/brand/brand-text';
import { RouterLink } from '@angular/router';
import { FAQ_ITEMS, type FaqItem } from './faq-content';

/**
 * The question list, as an accordion.
 *
 * Hand-rolled rather than `mat-accordion`: the design is a divider, a
 * question and a round toggle, and Material's expansion panel arrives as a
 * card with its own elevation, padding and indicator to be undone first.
 *
 * Panels open independently, so a visitor comparing two answers does not have
 * to keep reopening the first. The opening item starts open because a wall of
 * closed rows gives no clue what an answer looks like.
 */
@Component({
  selector: 'sc-faq',
  imports: [BrandText, MatIconModule, RouterLink],
  templateUrl: './faq.html',
  styleUrl: './faq.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Faq {
  readonly items = input<readonly FaqItem[]>(FAQ_ITEMS);

  private readonly openIds = signal<ReadonlySet<string>>(
    new Set(FAQ_ITEMS.length > 0 ? [FAQ_ITEMS[0].id] : []),
  );

  protected isOpen(id: string): boolean {
    return this.openIds().has(id);
  }

  protected toggle(id: string): void {
    this.openIds.update((open) => {
      const next = new Set(open);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }
}
