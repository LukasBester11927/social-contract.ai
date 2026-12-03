-- Maintain users.updated_at by trigger rather than by hand.
--
-- Background. 0003_triggers.sql attached set_updated_at to five tables and
-- deliberately skipped users, on the grounds that users predates that
-- migration and adding a trigger silently changes how an existing table
-- behaves. It asked for the call to be made separately. This is that call.
--
-- Decision. The trigger wins. Before this, apps/api/src/auth/auth.service.ts
-- set updated_at by hand on login, which is a line every future write to the
-- table has to remember and nothing enforces. One forgotten set leaves a row
-- whose updated_at is older than its real last change, and nothing surfaces
-- the mistake. The manual assignment has been removed alongside this
-- migration; the trigger is now the only writer.
--
-- Scope. users only. refresh_tokens has no updated_at column, because its
-- rows are written once and thereafter only revoked, so there is no mutable
-- state for a trigger to track.
--
-- Behaviour change. Any UPDATE on users now moves updated_at, including
-- updates that previously left it alone. That is the intent, but it is a
-- change to a table with existing rows, which is why it needed deciding
-- rather than assuming.

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
