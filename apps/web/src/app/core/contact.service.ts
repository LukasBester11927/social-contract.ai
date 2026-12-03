import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ContactEnquiryRequest,
  ContactEnquiryResponse,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';

/** `POST /api/contact-enquiries`, the site's one public write. */
@Injectable({ providedIn: 'root' })
export class ContactService {
  private readonly http = inject(HttpClient);

  /**
   * Submits an enquiry and returns its reference.
   *
   * A promise rather than an observable: there is exactly one response, the
   * caller awaits it once, and nothing cancels or retries a form submission.
   *
   * @throws HttpErrorResponse On a rejected submission. Expect 422 when the
   *   payload fails the server's schema and 429 once an address has sent five
   *   enquiries in an hour; both carry an `ApiErrorBody` with a message worth
   *   showing.
   */
  submitEnquiry(enquiry: ContactEnquiryRequest): Promise<ContactEnquiryResponse> {
    return firstValueFrom(
      this.http.post<ContactEnquiryResponse>('/contact-enquiries', enquiry),
    );
  }
}
