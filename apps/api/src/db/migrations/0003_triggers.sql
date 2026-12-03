-- Triggers. The Drizzle schema DSL has no trigger builder, so these are
-- hand-written and run after the tables they attach to.

-- 1. Keep updated_at current on the five tables that carry it.
--    Note: users and refresh_tokens are deliberately not included. users has
--    an updated_at column but has never had a trigger, so adding one here
--    would change the behaviour of a table that predates this migration.
--    Decide that separately.

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER trg_municipality_updated_at BEFORE UPDATE ON municipality
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

CREATE TRIGGER trg_sci_score_updated_at BEFORE UPDATE ON sci_score
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

CREATE TRIGGER trg_pillar_score_updated_at BEFORE UPDATE ON sci_pillar_score
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

CREATE TRIGGER trg_metric_value_updated_at BEFORE UPDATE ON metric_value
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

CREATE TRIGGER trg_content_page_updated_at BEFORE UPDATE ON content_page
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- 2. A scorecard model's pillar weights must sum to 1. The rule spans every
--    row for a given model, so it cannot be a column or table constraint.
--    DEFERRABLE INITIALLY DEFERRED means it fires at COMMIT rather than on
--    each row, so a whole model can be inserted pillar by pillar inside one
--    transaction without tripping partway through.

CREATE OR REPLACE FUNCTION assert_model_weights_sum_to_one()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    m uuid := coalesce(NEW.scorecard_model_id, OLD.scorecard_model_id);
    total numeric;
BEGIN
    SELECT round(sum(weight), 4) INTO total
      FROM scorecard_model_pillar WHERE scorecard_model_id = m;
    IF total IS NOT NULL AND total <> 1 THEN
        RAISE EXCEPTION 'scorecard model % pillar weights sum to %, expected 1', m, total;
    END IF;
    RETURN NULL;
END;
$$;
--> statement-breakpoint

CREATE CONSTRAINT TRIGGER trg_model_weights_sum
    AFTER INSERT OR UPDATE OR DELETE ON scorecard_model_pillar
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION assert_model_weights_sum_to_one();
