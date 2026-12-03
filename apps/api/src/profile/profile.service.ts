import type { UserProfileResponse } from '@social-contracts/shared/api-types';
import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import { userProfile, type UserProfile } from '../db/schema/user-profile';
import type { UserProfileInput } from './profile.schemas';

function toResponse(row: UserProfile): UserProfileResponse {
  return {
    audience: row.audience,
    industry: row.industry,
    primaryRole: row.primaryRole,
    dataUse: row.dataUse,
    discoverySource: row.discoverySource,
    completedAt: row.completedAt.toISOString(),
  };
}

/**
 * Read a profile.
 *
 * @returns Null when the form has not been filled in, which is the ordinary
 *   state for an account between verifying its address and completing
 *   onboarding, not an error.
 */
export async function findProfile(userId: string): Promise<UserProfileResponse | null> {
  const [row] = await db
    .select()
    .from(userProfile)
    .where(eq(userProfile.userId, userId))
    .limit(1);

  return row ? toResponse(row) : null;
}

/**
 * Write a profile, creating it or replacing the answers.
 *
 * An upsert rather than an insert, so a double submit is harmless and a later
 * edit needs no second endpoint. `completedAt` is left alone on conflict: it
 * records when onboarding was finished, and someone revising an answer a year
 * later has not just finished onboarding.
 *
 * @param userId The caller, from their access token. Never taken from the
 *   body: that would let anyone write anyone else's profile.
 */
export async function saveProfile(
  userId: string,
  input: UserProfileInput,
): Promise<UserProfileResponse> {
  const [row] = await db
    .insert(userProfile)
    .values({ userId, ...input })
    .onConflictDoUpdate({
      target: userProfile.userId,
      set: { ...input, updatedAt: new Date() },
    })
    .returning();

  return toResponse(row);
}
