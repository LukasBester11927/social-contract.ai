import { ChangeDetectionStrategy, Component } from '@angular/core';
import { EnquiryForm } from '../../contact/enquiry-form/enquiry-form';

/**
 * `/dashboard/contact`, the sidebar's "Contact us" entry.
 *
 * A page of its own rather than a link to the public `/contact`, because
 * `guestGuard` sends a signed-in visitor straight back to the dashboard from
 * there. The form is the public one, posting to the same
 * `POST /contact-enquiries`; only `sourcePage` differs, so the team can see
 * the enquiry came from a client inside the portal.
 *
 * The public page's FAQ is left out. It answers questions about the product
 * and billing for somebody deciding whether to sign up, which an account
 * holder has already done.
 */
@Component({
  selector: 'sc-dashboard-contact',
  imports: [EnquiryForm],
  templateUrl: './dashboard-contact.html',
  styleUrls: ['../dashboard-screen.scss', './dashboard-contact.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardContact {}
