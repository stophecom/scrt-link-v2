CREATE TYPE "public"."cron_run_status" AS ENUM('running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "cron_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job" text NOT NULL,
	"status" "cron_run_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"summary" jsonb
);
--> statement-breakpoint
CREATE TABLE "usage_counter" (
	"hour" timestamp with time zone NOT NULL,
	"metric" text NOT NULL,
	"dimension" text DEFAULT '' NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_counter_hour_metric_dimension_pk" PRIMARY KEY("hour","metric","dimension")
);
--> statement-breakpoint
CREATE TABLE "user_active_day" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	CONSTRAINT "user_active_day_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
-- Added without a default first, so existing organizations get NULL (unknown) rather
-- than the time of this migration; then backfilled from their creation audit event.
ALTER TABLE "organization" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
UPDATE "organization" o SET "created_at" = e."first_at"
FROM (
	SELECT "organization_id", min("occurred_at") AS "first_at" FROM "audit_event"
	WHERE "action" = 'organization.created' GROUP BY "organization_id"
) e
WHERE e."organization_id" = o."id";--> statement-breakpoint
ALTER TABLE "user_active_day" ADD CONSTRAINT "user_active_day_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cron_run_job_started_at_idx" ON "cron_run" USING btree ("job","started_at");--> statement-breakpoint
CREATE INDEX "user_active_day_day_idx" ON "user_active_day" USING btree ("day");--> statement-breakpoint
-- Backfill the history that still exists: signups, secret requests and their
-- responses (rows not yet removed by retention), and each user's last sign-in day.
-- user.created_at is a UTC timestamp without time zone.
INSERT INTO "usage_counter" ("hour", "metric", "dimension", "count")
SELECT date_trunc('hour', "created_at") AT TIME ZONE 'UTC', 'user.signed_up',
	CASE WHEN "google_id" IS NOT NULL AND "password_hash" IS NULL THEN 'google' ELSE 'email' END,
	count(*)
FROM "user" GROUP BY 1, 3;--> statement-breakpoint
INSERT INTO "usage_counter" ("hour", "metric", "dimension", "count")
SELECT date_trunc('hour', "created_at") AT TIME ZONE 'UTC', 'secret_request.created', '', count(*)
FROM "secret_request" GROUP BY 1;--> statement-breakpoint
INSERT INTO "usage_counter" ("hour", "metric", "dimension", "count")
SELECT date_trunc('hour', "responded_at"), 'secret_request.responded', '', count(*)
FROM "secret_request" WHERE "responded_at" IS NOT NULL GROUP BY 1;--> statement-breakpoint
INSERT INTO "user_active_day" ("user_id", "day")
SELECT "id", "last_login_at"::date FROM "user" WHERE "last_login_at" IS NOT NULL;