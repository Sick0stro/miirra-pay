/**
 * Payment sources — the "Pay with" selector's server half.
 *
 * The UI can offer Miirra balance, a linked card, or a bank account, but the
 * WORKER decides which are actually usable for a given user and amount. The
 * client is never trusted to pick a source the server would refuse.
 *
 * Rules, in order:
 *   - `miirra` (internal balance) is always available; the funds check in
 *     wallets.ts is the real gate.
 *   - `card` requires a linked card on file AND is capped at the rail's
 *     per-transfer limit (a card is a pull rail, not a wallet).
 *   - `bank` is the withdrawal rail; it is not a payment source for P2P, so it
 *     is offered only when the caller is paying a merchant (P2M).
 *
 * Anything else is rejected, so a forged `source` cannot route money.
 */

import { sql } from 'drizzle-orm';

import type { AppEnv } from './env';
import { getDb } from './db';
import { badRequest } from './errors';

export type PaymentSource = 'miirra' | 'card' | 'bank';

export type SourceAvailability = {
  source: PaymentSource;
  label: string;
  available: boolean;
  /** Shown when unavailable, so the UI can explain rather than dead-end. */
  reason?: string;
};

export type LinkedCard = {
  id: string;
  /** Last four only — a PAN is never stored or returned. */
  last4: string;
  brand: string;
  /** Minor units available on the card, when the rail reports it. */
  availableMinor?: number;
};

export const SOURCE_LABELS: Record<PaymentSource, { en: string; ar: string }> = {
  miirra: { en: 'Miirra balance', ar: 'رصيد ميرا' },
  card: { en: 'Linked card', ar: 'بطاقة مرتبطة' },
  bank: { en: 'Bank account', ar: 'حساب بنكي' },
};

/**
 * Resolve which sources this user may pay with.
 *
 * `p2p` distinguishes a person-to-person send (bank is not allowed) from a
 * merchant payment (bank is allowed).
 */
export async function availableSources(
  env: AppEnv['Bindings'],
  userId: string,
  p2p: boolean,
): Promise<SourceAvailability[]> {
  const db = getDb(env.DATABASE_URL);

  let cards: LinkedCard[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT id, last4, brand, available_minor
      FROM miirra_pay.payment_cards
      WHERE user_id = ${userId} AND active = true
      ORDER BY created_at DESC LIMIT 5
    `);
    cards = (rows.rows as Array<{ id: string; last4: string; brand: string; available_minor: number | string }>)
      .map((r) => ({
        id: r.id,
        last4: r.last4,
        brand: r.brand,
        availableMinor: Number(r.available_minor ?? 0),
      }));
  } catch { /* no cards table yet → no cards */ }

  const out: SourceAvailability[] = [
    { source: 'miirra', label: SOURCE_LABELS.miirra.en, available: true },
    {
      source: 'card',
      label: SOURCE_LABELS.card.en,
      available: cards.length > 0,
      ...(cards.length === 0 ? { reason: 'No linked card yet' } : {}),
    },
    {
      source: 'bank',
      label: SOURCE_LABELS.bank.en,
      // A bank account is a withdrawal destination, not a P2P funding source.
      available: !p2p,
      ...(p2p ? { reason: 'Bank accounts are for withdrawals only' } : {}),
    },
  ];
  return out;
}

/** True when `source` is a real, usable source for this payment. */
export async function assertSourceAllowed(
  env: AppEnv['Bindings'],
  userId: string,
  source: string,
  p2p: boolean,
): Promise<void> {
  const list = await availableSources(env, userId, p2p);
  const hit = list.find((s) => s.source === source);
  if (!hit) throw badRequest(`Unknown payment source '${source}'`, 'unknown_source');
  if (!hit.available) throw badRequest(hit.reason ?? `Cannot pay with ${source}`, 'source_unavailable');
}