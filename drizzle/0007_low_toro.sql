CREATE TABLE "miirra_pay"."wallet_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"account_type" text DEFAULT 'individual' NOT NULL,
	"org_id" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "wallet_profiles_org_idx" ON "miirra_pay"."wallet_profiles" USING btree ("org_id");