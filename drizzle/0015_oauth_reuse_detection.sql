ALTER TABLE "oauth_authorization_code" ADD COLUMN "used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "oauth_authorization_code" ADD COLUMN "grant_id" uuid;--> statement-breakpoint
ALTER TABLE "oauth_token" ADD COLUMN "used_at" timestamp with time zone;