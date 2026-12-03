import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** The last thing on the page before the footer: FAQ or talk to a person. */
@Component({
  selector: 'sc-contact-prompt',
  imports: [RouterLink],
  templateUrl: './contact-prompt.html',
  styleUrl: './contact-prompt.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContactPrompt {}
