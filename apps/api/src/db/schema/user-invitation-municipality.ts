import { index, pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core';
import { municipality } from './municipality';
import { userInvitation } from './user-invitation';

/**
 * The municipalities an invitation carries, copied into
 * `user_municipality_access` the moment the link is accepted.
 *
 * Held here rather than on the invitation as a `uuid[]`, so the register
 * enforces the reference: an array column cannot have a foreign key, and a
 * municipality deleted between the invitation going out and the link being
 * opened would otherwise become a dangling id that the accept path had to
 * filter out by hand.
 *
 * A composite primary key and no surrogate id. Nothing ever points at one of
 * these rows, they are never updated, and the pair is the whole of the fact.
 */
export const userInvitationMunicipality = pgTable(
  'user_invitation_municipality',
  {
    invitationId: uuid('invitation_id')
      .notNull()
      .references(() => userInvitation.id, { onDelete: 'cascade' }),
    municipalityId: uuid('municipality_id')
      .notNull()
      .references(() => municipality.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({
      name: 'pk_user_invitation_municipality',
      columns: [table.invitationId, table.municipalityId],
    }),
    index('idx_user_invitation_municipality_municipality').on(table.municipalityId),
  ],
);

export type UserInvitationMunicipality = typeof userInvitationMunicipality.$inferSelect;
export type NewUserInvitationMunicipality =
  typeof userInvitationMunicipality.$inferInsert;
