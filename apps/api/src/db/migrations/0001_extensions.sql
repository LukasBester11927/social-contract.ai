-- Extensions the schema depends on. drizzle-kit does not emit these, so they
-- live in a custom migration that runs before the tables that need them.
--
-- citext:  case-insensitive text, used by the email columns on
--          user_invitation, auth_login_attempt and contact_enquiry.
-- pg_trgm: trigram matching, used by idx_municipality_name_trgm for the
--          fuzzy municipality name search.
--
-- gen_random_uuid() needs no extension: it has been in core since Postgres 13
-- and this project targets 17.

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
