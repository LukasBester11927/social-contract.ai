import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  UserProfileRequest,
  UserProfileResponse,
} from '@social-contracts/shared/api-types';
import { firstValueFrom } from 'rxjs';

/** The onboarding profile: `GET` and `PUT /api/profile/me`. */
@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);

  /**
   * @returns Null when the form has not been filled in yet, which the API
   *   reports as a 200 rather than a 404.
   */
  findMine(): Promise<UserProfileResponse | null> {
    return firstValueFrom(this.http.get<UserProfileResponse | null>('/profile/me'));
  }

  /**
   * @throws HttpErrorResponse 422 when an answer is not on the list the form
   *   was built from, which means the two have drifted.
   */
  save(profile: UserProfileRequest): Promise<UserProfileResponse> {
    return firstValueFrom(this.http.put<UserProfileResponse>('/profile/me', profile));
  }
}
