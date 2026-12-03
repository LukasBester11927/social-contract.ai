import { ChangeDetectionStrategy, Component } from '@angular/core';
import { EnquiryForm } from './enquiry-form/enquiry-form';
import { Faq } from './faq/faq';

/**
 * Questions first, form second.
 *
 * The order is the point of the page: `contact_enquiry` rows cost someone an
 * answer each, so the FAQ sits above the form and the opening paragraph sends
 * people to it before they start typing.
 */
@Component({
  selector: 'sc-contact',
  imports: [EnquiryForm, Faq],
  templateUrl: './contact.html',
  styleUrl: './contact.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Contact {}
