CREATE TYPE "public"."invite_status" AS ENUM('pending', 'accepted', 'revoked', 'expired');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('Member', 'Admin', 'Owner');--> statement-breakpoint
CREATE TYPE "public"."read_receipt" AS ENUM('none', 'email', 'ntfy');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TYPE "public"."scope" AS ENUM('global', 'user', 'whiteLabel');--> statement-breakpoint
CREATE TYPE "public"."secret_type_enum" AS ENUM('text', 'file', 'redirect', 'snap', 'neogram');--> statement-breakpoint
CREATE TYPE "public"."stripe_webhook_event_status" AS ENUM('received', 'processed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."subscription_tier" AS ENUM('Confidential', 'Secret', 'Top Secret', 'Secret Service', 'Top Secret Service');--> statement-breakpoint
CREATE TABLE "api_key" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked" boolean DEFAULT false,
	"user_id" uuid,
	"organization_id" uuid
);
--> statement-breakpoint
CREATE TABLE "email_verification_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invite" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"organization_id" uuid,
	"membershipRole" "membership_role" DEFAULT 'Member',
	"token" text NOT NULL,
	"status" "invite_status" DEFAULT 'pending',
	"invited_by_user_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"accepted_at" timestamp,
	CONSTRAINT "invite_email_organization_id_unique" UNIQUE("email","organization_id")
);
--> statement-breakpoint
CREATE TABLE "membership" (
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"role" "membership_role" DEFAULT 'Member',
	CONSTRAINT "membership_user_id_organization_id_pk" PRIMARY KEY("user_id","organization_id")
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_by" uuid,
	"stripe_customer_id" text,
	"subscription_tier" "subscription_tier" DEFAULT 'Confidential',
	"billing_owner_id" uuid
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"hash" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "secret" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"secret_id_hash" text NOT NULL,
	"receipt_id" text,
	"public_key" text NOT NULL,
	"meta" text,
	"content" text,
	"public_note" text,
	"password_hash" text,
	"password_attempts" smallint DEFAULT 0 NOT NULL,
	"view_limit" smallint DEFAULT 1 NOT NULL,
	"view_count" smallint DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"retrieved_at" timestamp with time zone,
	"user_id" uuid,
	"white_label_site_id" uuid,
	CONSTRAINT "secret_secret_id_hash_unique" UNIQUE("secret_id_hash")
);
--> statement-breakpoint
CREATE TABLE "secret_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id_hash" text NOT NULL,
	"public_key" text NOT NULL,
	"encrypted_private_key" text NOT NULL,
	"encrypted_note" text,
	"encrypted_note_for_owner" text,
	"receipt_id" text,
	"allow_text" boolean DEFAULT true NOT NULL,
	"allow_attachment" boolean DEFAULT false NOT NULL,
	"wrapped_response_key" text,
	"encrypted_response_meta" text,
	"encrypted_response_content" text,
	"encrypted_response_file" text,
	"response_file_public_key" text,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"viewed_at" timestamp with time zone,
	"user_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "secret_request_request_id_hash_unique" UNIQUE("request_id_hash")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"scope" "scope",
	"total_secrets" integer DEFAULT 1,
	"text_secrets" integer DEFAULT 0,
	"file_secrets" integer DEFAULT 0,
	"redirect_secrets" integer DEFAULT 0,
	"snap_secrets" integer DEFAULT 0,
	"neogram_secrets" integer DEFAULT 0,
	"total_secret_requests" integer DEFAULT 0,
	"white_label_site_id" uuid,
	"user_id" uuid,
	CONSTRAINT "stats_white_label_site_id_unique" UNIQUE("white_label_site_id"),
	CONSTRAINT "stats_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "stripe_webhook_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" text NOT NULL,
	"type" text NOT NULL,
	"customer_id" text,
	"payload" jsonb NOT NULL,
	"status" "stripe_webhook_event_status" DEFAULT 'received' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "stripe_webhook_event_event_id_unique" UNIQUE("event_id")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text,
	"auth_version" integer DEFAULT 1 NOT NULL,
	"name" text,
	"picture" text,
	"google_id" text,
	"stripe_customer_id" text,
	"role" "role" DEFAULT 'user',
	"subscriptionTier" "subscription_tier" DEFAULT 'Confidential',
	"preferences" jsonb,
	"email_verified" boolean,
	"encryption_enabled" boolean DEFAULT false,
	"last_login_at" timestamp,
	"created_att" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "user_encryption_key" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"pdk_salt" text NOT NULL,
	"pdk_iterations" integer DEFAULT 600000 NOT NULL,
	"encrypted_master_key" text NOT NULL,
	"recovery_encrypted_master_key" text,
	"recovery_key_hash" text,
	"uses_encryption_passphrase" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "user_encryption_key_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ntfy_endpoint" text,
	"email" text,
	"readReceipt" "read_receipt" DEFAULT 'none',
	"user_id" uuid NOT NULL,
	CONSTRAINT "user_settings_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "white_label_site" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"custom_domain" text,
	"published" boolean,
	"private" boolean,
	"name" text,
	"locale" text,
	"theme" jsonb,
	"messages" jsonb,
	"enabledSecretTypes" "secret_type_enum"[] DEFAULT '{"text"}' NOT NULL,
	"enable_secret_requests" boolean DEFAULT false NOT NULL,
	"logo" text,
	"logo_dark_mode" text,
	"app_icon" text,
	"og_image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"organization_id" uuid,
	"user_id" uuid,
	CONSTRAINT "white_label_site_custom_domain_unique" UNIQUE("custom_domain"),
	CONSTRAINT "white_label_site_organization_id_unique" UNIQUE("organization_id"),
	CONSTRAINT "white_label_site_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite" ADD CONSTRAINT "invite_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_billing_owner_id_user_id_fk" FOREIGN KEY ("billing_owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "secret" ADD CONSTRAINT "secret_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "secret" ADD CONSTRAINT "secret_white_label_site_id_white_label_site_id_fk" FOREIGN KEY ("white_label_site_id") REFERENCES "public"."white_label_site"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "secret_request" ADD CONSTRAINT "secret_request_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stats" ADD CONSTRAINT "stats_white_label_site_id_white_label_site_id_fk" FOREIGN KEY ("white_label_site_id") REFERENCES "public"."white_label_site"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stats" ADD CONSTRAINT "stats_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_encryption_key" ADD CONSTRAINT "user_encryption_key_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "white_label_site" ADD CONSTRAINT "white_label_site_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "white_label_site" ADD CONSTRAINT "white_label_site_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rate_limit_expires_at_idx" ON "rate_limit" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "secret_request_user_id_idx" ON "secret_request" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "stripe_webhook_event_customer_id_idx" ON "stripe_webhook_event" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "stripe_webhook_event_type_idx" ON "stripe_webhook_event" USING btree ("type");