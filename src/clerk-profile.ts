/**
 * The caller's own Clerk profile.
 *
 * `/v1/me` used to return the auth layer's `name`, which is null for a
 * phone-only Clerk signup — so the wallet showed "Miirra user" and an avatar
 * with a generic initial for a real, verified human. A user can set all of
 * this in Clerk (name, username, photo, phone, email, plus the security
 * methods they enable), so ask Clerk for the whole record rather than
 * guessing.
 *
 * This is the caller's OWN record only. It is never used to resolve anybody
 * else's name (that is the directory in src/routes/wallets.ts), and it never
 * carries financial data — it is identity, so it stays server-side behind
 * `CLERK_SECRET_KEY`.
 */

import type { AppEnv } from './env';

/** One verified phone number. */
export type ClerkPhone = {
  /** E.164. */
  number: string;
  /** True when Clerk considers it verified. */
  verified: boolean;
  /** True for the primary number (defaults to the first). */
  primary: boolean;
};

/** One verified email address. */
export type ClerkEmail = {
  address: string;
  verified: boolean;
  primary: boolean;
};

/** A linked external account (Google, Apple, …). */
export type ClerkExternal = {
  provider: string;
  /** The account's own identifier at the provider. */
  identification: string | null;
  /** The email the provider gave us, when it did. */
  email: string | null;
};

/**
 * The identity facts the wallet shows. Everything here comes from Clerk; the
 * worker never invents or infers any of it.
 */
export type ClerkProfile = {
  /** Best display name: full name → @username → phone → null. */
  name: string | null;
  first: string | null;
  last: string | null;
  /** Clerk profile photo, when the user has one. */
  imageUrl: string | null;
  username: string | null;
  /** The primary phone, if any. */
  phone: string | null;
  /** Every phone, with verification state. */
  phones: ClerkPhone[];
  /** The primary email, if any. */
  email: string | null;
  emails: ClerkEmail[];
  /** Linked external identities. */
  externals: ClerkExternal[];
  /** Password auth is on. */
  hasPassword: boolean;
  /** At least one second factor is enrolled (TOTP / SMS / backup codes). */
  hasTwoFactor: boolean;
  /** True when Clerk says the account is fully locked down. */
  twoFactorEnabled: boolean;
  createdAt: number | null;
  updatedAt: number | null;
};

const EMPTY: ClerkProfile = {
  name: null,
  first: null,
  last: null,
  imageUrl: null,
  username: null,
  phone: null,
  phones: [],
  email: null,
  emails: [],
  externals: [],
  hasPassword: false,
  hasTwoFactor: false,
  twoFactorEnabled: false,
  createdAt: null,
  updatedAt: null,
};

/** Build a display name from a Clerk user object. */
export function displayNameOf(u: any): string | null {
  const full = [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim();
  return full || u?.username || u?.phone_numbers?.[0]?.phone_number || null;
}

function mapPhone(p: any, i: number): ClerkPhone {
  return {
    number: p?.phone_number ?? '',
    verified: !!p?.verification?.status && p.verification.status === 'verified',
    primary: i === 0,
  };
}

function mapEmail(e: any, i: number): ClerkEmail {
  return {
    address: e?.email_address ?? '',
    verified: !!e?.verification?.status && e.verification.status === 'verified',
    primary: i === 0,
  };
}

/**
 * Fetch the caller's own Clerk profile. Resolves to a minimal shape and never
 * throws — an outage or a missing secret yields nulls so the wallet still
 * renders (with the fallbacks it already had).
 */
export async function myClerkProfile(
  env: AppEnv['Bindings'],
  userId: string,
): Promise<ClerkProfile> {
  const secret = (env as { CLERK_SECRET_KEY?: string }).CLERK_SECRET_KEY;
  if (!secret || !userId.startsWith('user_')) return { ...EMPTY };

  try {
    const r = await fetch(`https://api.clerk.com/v1/users/${userId}`, {
      headers: { authorization: 'Bearer ' + secret },
    });
    if (!r.ok) return { ...EMPTY };
    const u: any = await r.json();

    const phones = (u?.phone_numbers ?? []).map((p: any, i: number) => mapPhone(p, i));
    const emails = (u?.email_addresses ?? []).map((e: any, i: number) => mapEmail(e, i));
    const externals = (u?.external_accounts ?? []).map((x: any) => ({
      provider: x?.provider ?? '',
      identification: x?.identification ?? null,
      email: x?.email_address ?? null,
    }));

    // Clerk reports second factors through `totp_secret` and through the
    // backup-code flag; treat either as enrolled.
    const hasTwoFactor = !!(u?.totp_secret || u?.backup_codes?.length || u?.mfa_enabled);

    return {
      name: displayNameOf(u),
      first: u?.first_name ?? null,
      last: u?.last_name ?? null,
      imageUrl: u?.image_url ?? null,
      username: u?.username ?? null,
      phone: phones.find((p: ClerkPhone) => p.primary)?.number ?? null,
      phones,
      email: emails.find((e: ClerkEmail) => e.primary)?.address ?? null,
      emails,
      externals,
      hasPassword: !!u?.password_enabled,
      hasTwoFactor,
      twoFactorEnabled: hasTwoFactor,
      createdAt: u?.created_at ?? null,
      updatedAt: u?.updated_at ?? null,
    };
  } catch {
    return { ...EMPTY };
  }
}

/** Stable two-letter initial for the avatar fallback. */
export function initialsOf(name: string | null): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  const a = parts[0]?.[0];
  const b = parts[1]?.[0];
  if (a && b) return (a + b).toUpperCase();
  return (a ?? 'M').toUpperCase();
}

/** A human sentence describing how the account is protected. */
export function securitySummary(p: ClerkProfile): string {
  const bits: string[] = [];
  if (p.hasPassword) bits.push('Password');
  if (p.hasTwoFactor) bits.push('2-step');
  const linked = p.externals.length;
  if (linked) bits.push(`${linked} linked`);
  return bits.length ? bits.join(' · ') : 'No password yet';
}