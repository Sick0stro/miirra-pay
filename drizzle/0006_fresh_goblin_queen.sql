CREATE TABLE "miirra_pay"."wallet_kyc_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"doc_type" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"didit_session_id" text,
	"document_ref" text,
	"metadata" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "miirra_pay"."wallet_transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"user_id" text NOT NULL,
	"transaction_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"fee_minor" bigint DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"pending" boolean DEFAULT false NOT NULL,
	"counterparty_user_id" text,
	"reference" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "kyc_user_idx" ON "miirra_pay"."wallet_kyc_documents" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kyc_session_uq" ON "miirra_pay"."wallet_kyc_documents" USING btree ("didit_session_id");--> statement-breakpoint
CREATE INDEX "wallet_tx_user_idx" ON "miirra_pay"."wallet_transactions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "wallet_tx_account_idx" ON "miirra_pay"."wallet_transactions" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_tx_idem_uq" ON "miirra_pay"."wallet_transactions" USING btree ("transaction_id","account_id");