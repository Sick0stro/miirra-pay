CREATE TABLE "miirra_pay"."wallet_pins" (
	"user_id" text PRIMARY KEY NOT NULL,
	"pin_hash" text NOT NULL,
	"pin_salt" text NOT NULL,
	"iterations" integer DEFAULT 100000 NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" bigint,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "wallet_pins_locked_idx" ON "miirra_pay"."wallet_pins" USING btree ("locked_until");