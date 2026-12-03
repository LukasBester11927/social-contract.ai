import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CitizenFeedbackRequest,
  CitizenFeedbackResponse,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';

/** `POST /api/municipalities/:code/feedback`. */
@Injectable({ providedIn: 'root' })
export class FeedbackService {
  private readonly http = inject(HttpClient);

  /**
   * Sends feedback about one municipality and returns its reference.
   *
   * A promise for the same reason `ContactService.submitEnquiry` is one: a
   * form submission has one answer and nothing to cancel.
   *
   * @param code Demarcation code, used as a path segment.
   * @throws HttpErrorResponse On a rejected submission: 422 for a payload that
   *   fails the schema, 404 for a municipality that is not published, 429 once
   *   an account has sent ten in an hour. Each carries an `ApiErrorBody`.
   */
  submit(
    code: string,
    feedback: CitizenFeedbackRequest,
  ): Promise<CitizenFeedbackResponse> {
    return firstValueFrom(
      this.http.post<CitizenFeedbackResponse>(
        `/municipalities/${encodeURIComponent(code)}/feedback`,
        feedback,
      ),
    );
  }
}
