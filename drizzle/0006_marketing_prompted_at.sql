ALTER TABLE "user" ADD COLUMN "marketing_prompted_at" timestamp;--> statement-breakpoint
-- Users already asked, so the in-app prompt skips them: everyone who changed the setting,
-- and accounts created after the welcome wizard started asking (production deploy of
-- 2026-12-06, about 19:30 UTC). Timestamps are UTC (the database's now()).
UPDATE "user" SET "marketing_prompted_at" = COALESCE("marketing_opt_in_changed_at", "created_at")
WHERE "marketing_opt_in_changed_at" IS NOT NULL OR "created_at" >= '2026-12-06 19:30:00';
