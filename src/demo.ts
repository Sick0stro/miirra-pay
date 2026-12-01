import { sql } from 'drizzle-orm';

import type { AppEnv } from './env';
import { getDb } from './db';
import { ledgerFromEnv } from './runtime';
import { accountIdFor, SYSTEM, transferIdFor } from './ledger-codes';
import { LedgerCode } from './ledger-service';
import { uuid } from './ids';
import { appendAudit } from './audit';

/**
 * Demo mode — every account is PRE-FUNDED once (default 100 LYD) on first use,
 * and can transact with any other demo account on the REAL ledger. The only
 * difference from "real" (for now) is that demo accounts start funded and need
 * no top-up. The grant is persistent (written to the ledger + a marker row), so
 * it happens exactly once per account.
 */
export const DEMO_GRANT_MINOR = 100_000; // 100.000 LYD (2-dp minor)

export async function maybeDemoFund(env: AppEnv['Bindings'], userId: string): Promise<void> {
  if (env.DEMO_MODE !== '1') return;
  const db = getDb(env.DATABASE_URL);
  const marker = `demo:${userId}`;

  // Already funded? (marker row exists)
  const done = await db.execute(sql`
    SELECT 1 FROM miirra_pay.payment_transactions WHERE idempotency_key = ${marker} LIMIT 1
  `);
  if (done.rows.length > 0) return;

  const now = Date.now();
  const txId = uuid();
  const accountIdStr = accountIdFor('user', userId).toString();
  const transferId = transferIdFor(txId, 'faucet:credit').toString();

  // Credit the REAL ledger (idempotent by the deposit reference).
  const ledger = ledgerFromEnv(env);
  await ledger.ensureSystemAccounts();
  await ledger.ensureAccount('user', userId);
  await ledger.postTopUpCredit({ depositReference: marker, userId, amount: BigInt(DEMO_GRANT_MINOR) });

  // Persist the marker + projection + audit (same shape a real credit writes).
  await db.execute(sql`
    INSERT INTO miirra_pay.payment_transactions
      (id, idempotency_key, transaction_type, direction, principal_minor, commission_minor, fee_minor,
       refundable_minor, tb_ledger_phase, status, last_event, created_at, updated_at, finalised_at)
    VALUES (${txId}, ${marker}, 'P2P', 'outbound', ${DEMO_GRANT_MINOR}, 0, 0,
            0, 'posted', 'completed', 'demo_fund', ${now}, ${now}, ${now})
  `);
  await db.execute(sql`
    INSERT INTO miirra_pay.ledger_transfer_bindings
      (id, transaction_id, tb_transfer_id, leg, phase, debit_account_id, credit_account_id, amount_minor, code, created_at)
    VALUES (${uuid()}, ${txId}, ${transferId}, 'demo:credit', 'posted',
            ${SYSTEM.PLATFORM_CLEARING.toString()}, ${accountIdStr}, ${DEMO_GRANT_MINOR}, ${LedgerCode.TX_TOPUP}, ${now})
    ON CONFLICT (tb_transfer_id) DO NOTHING
  `);
  await appendAudit(db, {
    actor: 'demo:fund',
    action: 'demo.account.funded',
    entity: 'wallet_demo',
    entityId: txId,
    amountMinor: DEMO_GRANT_MINOR,
    detail: JSON.stringify({ userId }),
  });
}