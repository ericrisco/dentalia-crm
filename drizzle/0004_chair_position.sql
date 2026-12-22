-- Chairs were listed by name as text, so "Gabinete 10" came before "Gabinete 2". Each clinic now orders them itself.
-- Existing chairs start in natural order: the first number in the name, then the name. Names without a number go last.
ALTER TABLE "chairs" ADD COLUMN "position" integer;
--> statement-breakpoint
UPDATE "chairs" c SET "position" = o.position
  FROM (
    SELECT id, row_number() OVER (
      PARTITION BY clinic_id
      ORDER BY (substring(name FROM '[0-9]+'))::numeric NULLS LAST, name
    ) AS position
    FROM "chairs"
  ) o
  WHERE o.id = c.id;
--> statement-breakpoint
ALTER TABLE "chairs" ALTER COLUMN "position" SET NOT NULL;
