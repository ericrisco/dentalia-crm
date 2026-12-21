-- The guards of 0001 looked at the new parent only, so moving a row out of a presented quote was possible in SQL.
-- Alternatives and phases never change parent. A treatment may change phase while its quote is a draft.
CREATE FUNCTION forbid_new_parent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% cannot move to another parent', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER plan_alternatives_fixed_parent BEFORE UPDATE ON plan_alternatives
  FOR EACH ROW WHEN (NEW.version_id IS DISTINCT FROM OLD.version_id) EXECUTE FUNCTION forbid_new_parent();
--> statement-breakpoint
CREATE TRIGGER plan_phases_fixed_parent BEFORE UPDATE ON plan_phases
  FOR EACH ROW WHEN (NEW.alternative_id IS DISTINCT FROM OLD.alternative_id) EXECUTE FUNCTION forbid_new_parent();
--> statement-breakpoint
CREATE FUNCTION guard_plan_line_origin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_version uuid;
BEGIN
  SELECT a.version_id INTO v_version FROM plan_phases p JOIN plan_alternatives a ON a.id = p.alternative_id
    WHERE p.id = OLD.phase_id;
  IF NOT version_is_draft(v_version) THEN
    RAISE EXCEPTION 'quote version is frozen' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER plan_lines_frozen_origin BEFORE UPDATE ON plan_lines
  FOR EACH ROW WHEN (NEW.phase_id IS DISTINCT FROM OLD.phase_id) EXECUTE FUNCTION guard_plan_line_origin();
