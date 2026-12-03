import {
  DestroyRef,
  Directive,
  ElementRef,
  effect,
  inject,
  input,
} from '@angular/core';
import { MatTooltip } from '@angular/material/tooltip';

/**
 * Shows the element's full text in a tooltip, but only while CSS has cut it
 * short with an ellipsis.
 *
 * Not a plain `title`: the browser waits about a second before showing one,
 * never shows it on a touch screen, and shows it over text that was never
 * truncated, which is a tooltip repeating what is already on screen.
 *
 * A `ResizeObserver` rather than a check on hover, because `MatTooltip` adds
 * its own pointer listeners and nothing guarantees ours run first. The bar's
 * width is its score, so a resize is also what a new score looks like.
 */
@Directive({
  selector: '[scTruncatedTooltip]',
  hostDirectives: [MatTooltip],
})
export class TruncatedTooltip {
  /** The full text, normally the same string the element renders. */
  readonly scTruncatedTooltip = input.required<string>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly tooltip = inject(MatTooltip);

  constructor() {
    const observer = new ResizeObserver(() => this.sync());
    observer.observe(this.host);
    inject(DestroyRef).onDestroy(() => observer.disconnect());

    effect(() => {
      this.tooltip.message = this.scTruncatedTooltip();
      this.sync();
    });
  }

  private sync(): void {
    this.tooltip.disabled = this.host.scrollWidth <= this.host.clientWidth;
  }
}
