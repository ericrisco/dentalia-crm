ALTER TABLE "payments" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "cancelled_by" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_cancelled_by_fk" FOREIGN KEY ("clinic_id","cancelled_by") REFERENCES "public"."users"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_cancel_ck" CHECK (("payments"."cancelled_at" is null and "payments"."cancelled_by" is null and "payments"."cancel_reason" is null) or ("payments"."cancelled_at" is not null and "payments"."cancelled_by" is not null and "payments"."cancel_reason" is not null));