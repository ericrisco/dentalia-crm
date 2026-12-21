-- Rules that must hold whatever the application does. drizzle-kit does not manage these objects.

-- 1. Append-only tables: the audit trail and the consent history are evidence.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER patient_consents_append_only BEFORE UPDATE OR DELETE ON patient_consents
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER plan_acceptances_append_only BEFORE UPDATE OR DELETE ON plan_acceptances
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint

-- 2. A quote version is frozen from the moment it is presented. Only treatment progress may change.
CREATE FUNCTION version_is_draft(p_version uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT status = 'draft' FROM plan_versions WHERE id = p_version
$$;
--> statement-breakpoint
CREATE FUNCTION guard_plan_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'draft' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE'
     OR NEW.status = 'draft'
     OR (NEW.plan_id, NEW.version, NEW.valid_until, NEW.payment_terms, NEW.presented_at)
        IS DISTINCT FROM (OLD.plan_id, OLD.version, OLD.valid_until, OLD.payment_terms, OLD.presented_at)
     OR (OLD.status = 'accepted' AND NEW.status <> 'accepted') THEN
    RAISE EXCEPTION 'quote version % is frozen', OLD.version USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER plan_versions_frozen BEFORE UPDATE OR DELETE ON plan_versions
  FOR EACH ROW EXECUTE FUNCTION guard_plan_version();
--> statement-breakpoint
CREATE FUNCTION guard_plan_alternative() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM plan_versions
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.version_id ELSE NEW.version_id END;
  IF v_status <> 'draft' THEN
    -- The patient may still choose another alternative of a presented quote.
    IF TG_OP = 'UPDATE' AND v_status = 'presented'
       AND (NEW.version_id, NEW.label, NEW.title) IS NOT DISTINCT FROM (OLD.version_id, OLD.label, OLD.title) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'quote version is frozen' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER plan_alternatives_frozen BEFORE INSERT OR UPDATE OR DELETE ON plan_alternatives
  FOR EACH ROW EXECUTE FUNCTION guard_plan_alternative();
--> statement-breakpoint
CREATE FUNCTION guard_plan_phase() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_version uuid;
BEGIN
  SELECT version_id INTO v_version FROM plan_alternatives
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.alternative_id ELSE NEW.alternative_id END;
  IF NOT version_is_draft(v_version) THEN
    RAISE EXCEPTION 'quote version is frozen' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER plan_phases_frozen BEFORE INSERT OR UPDATE OR DELETE ON plan_phases
  FOR EACH ROW EXECUTE FUNCTION guard_plan_phase();
--> statement-breakpoint
CREATE FUNCTION guard_plan_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_version uuid;
BEGIN
  SELECT a.version_id INTO v_version FROM plan_phases p JOIN plan_alternatives a ON a.id = p.alternative_id
    WHERE p.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.phase_id ELSE NEW.phase_id END;
  IF NOT version_is_draft(v_version) THEN
    IF TG_OP = 'UPDATE'
       AND to_jsonb(NEW) - '{decision,done_at,done_by}'::text[] = to_jsonb(OLD) - '{decision,done_at,done_by}'::text[] THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'quote version is frozen' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER plan_lines_frozen BEFORE INSERT OR UPDATE OR DELETE ON plan_lines
  FOR EACH ROW EXECUTE FUNCTION guard_plan_line();
--> statement-breakpoint

-- 3. ISO 3950 (FDI) tooth numbers: permanent 11-48, primary 51-85.
ALTER TABLE plan_lines ADD CONSTRAINT plan_lines_fdi_ck CHECK (
  tooth IS NULL
  OR (tooth / 10 BETWEEN 1 AND 4 AND tooth % 10 BETWEEN 1 AND 8)
  OR (tooth / 10 BETWEEN 5 AND 8 AND tooth % 10 BETWEEN 1 AND 5)
);
--> statement-breakpoint

-- 4. One chair and one professional hold one live appointment at a time.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE appointments ADD CONSTRAINT appointments_chair_overlap
  EXCLUDE USING gist (chair_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (status IN ('booked', 'confirmed', 'attended'));
--> statement-breakpoint
ALTER TABLE appointments ADD CONSTRAINT appointments_professional_overlap
  EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (status IN ('booked', 'confirmed', 'attended'));
