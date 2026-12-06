CREATE TABLE "miirra_pay"."payment_cards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"last4" text NOT NULL,
	"brand" text NOT NULL,
	"available_minor" bigint,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "payment_cards_user_idx" ON "miirra_pay"."payment_cards" USING btree ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "payment_cards_user_last4_uq" ON "miirra_pay"."payment_cards" USING btree ("user_id","last4");