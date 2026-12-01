import { sql } from 'drizzle-orm';

import { ApiError } from './errors';
import type { KycTier } from './risk-policy';

/**
 * Tiered KYC/KYB gate (Risk Management Policy; Didit is the verification provider).
 *
 * Rule: a user may move up to 299.00 LYD per rolling 24h without verification.
 * Any outflow that would take the 24h total ABOVE 299.00 LYD requires a
 * VERIFIED user (Didit KYC/KYB approved). Higher amounts map to higher tiers
 * (SDD → CDD → EDD) per the Risk Policy; the >1,000 LYD face gate is separate.
 *
 * "Verified" = an approved Didit verification for this user (vendor_verifications
 * or wallet_kyc_documents). The check is SERVER-SIDE; the client is only told
 * the status so it can prompt the user to verify.
 */

export const KYC_24H_LIMIT_MINOR = 299 * 100; // 299.00 LYD

export type KycStatus = {
  verified: boolean;
  tier: KycTier;
  /** 'unverified' | 'sdd' | 'cdd' | 'edd' */
  level: 'unverified' | 'sdd' | 'cdd' | 'edd';
};

export async function kycStatus(db: ReturnType<typeof import('./db').getDb>, userId: string): Promise<KycStatus> {
  try {
    const docs = await db.execute(sql`
      SELECT status FROM miirra_pay.wallet_kyc_documents
      WHERE user_id = ${userId} AND status = 'approved' LIMIT 1
    `);
    const ver = await db.execute(sql`
      SELECT status FROM miirra_pay.vendor_verifications
      WHERE vendor_data LIKE ${`miirra:${userId}:%`} AND status = 'approved' LIMIT 1
    `);
    const verified = docs.rows.length > 0 || ver.rows.length > 0;
    if (!verified) return { verified: false, tier: 'SDD', level: 'unverified' };
    // A verified user is at least SDD; higher tiers are a policy/ops decision.
    return { verified: true, tier: 'SDD', level: 'sdd' };
  } catch {
    return { verified: false, tier: 'SDD', level: 'unverified' };
  }
}

/** Sum of the user's outflow (minor units) in the last 24h. */
export async function outflow24hMinor(db: ReturnType<typeof import('./db').getDb>, userId: string): Promise<number> {
  const since = Date.now() - 24 * 3600_000;
  const rows = await db.execute(sql`
    SELECT COALESCE(SUM(amount_minor), 0) AS spent
    FROM miirra_pay.wallet_transactions
    WHERE user_id = ${userId} AND direction = 'out' AND created_at >= ${since}
  `);
  return Number((rows.rows[0] as { spent?: string | number } | undefined)?.spent ?? 0);
}

/**
 * Enforce the 299 LYD / 24h verified-user rule. Throws 403 `kyc_required` when
 * the new outflow would exceed the limit and the user is not verified.
 */
export async function requireKycForOutflow(
  db: ReturnType<typeof import('./db').getDb>,
  userId: string,
  newAmountMinor: number,
): Promise<void> {
  const spent = await outflow24hMinor(db, userId);
  if (spent + newAmountMinor <= KYC_24H_LIMIT_MINOR) return;
  const k = await kycStatus(db, userId);
  if (!k.verified) {
    throw new ApiError(
      403,
      'kyc_required',
      'Complete KYC/KYB verification to send more than 299.00 LYD in 24 hours.',
    );
  }
}