ALTER TABLE "secret_request" ALTER COLUMN "encrypted_private_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "allow_agent_access" boolean DEFAULT true NOT NULL;