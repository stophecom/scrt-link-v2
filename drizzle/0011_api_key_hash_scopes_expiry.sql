ALTER TABLE "api_key" ALTER COLUMN "key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "api_key" ADD COLUMN "key_hash" text;--> statement-breakpoint
ALTER TABLE "api_key" ADD COLUMN "key_hint" text;--> statement-breakpoint
ALTER TABLE "api_key" ADD COLUMN "scopes" text[];--> statement-breakpoint
ALTER TABLE "api_key" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "api_key" ADD COLUMN "last_used_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "api_key_user_id_idx" ON "api_key" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "api_key_organization_id_idx" ON "api_key" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_key_hash_unique" UNIQUE("key_hash");--> statement-breakpoint
-- Existing keys: hash them (SHA-256 hex, as the app computes it), record a display hint,
-- and grant explicitly the scopes they implicitly had (every scope of their kind).
-- The plaintext `key` column is kept for the previous deployment; a later migration drops it.
UPDATE "api_key"
SET "key_hash" = encode(sha256(convert_to("key", 'UTF8')), 'hex'),
	"key_hint" = left("key", 3) || '…' || right("key", 4)
WHERE "key" IS NOT NULL AND "key_hash" IS NULL;--> statement-breakpoint
UPDATE "api_key"
SET "scopes" = CASE
	WHEN "organization_id" IS NULL THEN ARRAY['secrets:read', 'secrets:write', 'requests:read', 'requests:write']
	ELSE ARRAY['secrets:write', 'audit:read']
END
WHERE "scopes" IS NULL;
