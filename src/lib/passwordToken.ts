import { createHash, randomBytes } from "node:crypto";

/**
 * One-time password links (pure helpers — no DB).
 *
 *   invite — first-time "set your password" link for a new user.
 *   reset  — sent by an admin when rotating an existing user's password.
 *
 * The raw token only ever lives in the emailed link; the DB stores its SHA-256.
 */
export type PasswordTokenPurpose = "invite" | "reset";

export const PASSWORD_TOKEN_TTL_HOURS: Readonly<Record<PasswordTokenPurpose, number>> = {
  invite: 24 * 7,
  reset: 24,
};

/** 256 bits of randomness, URL-safe. */
export function createRawToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function tokenExpiry(purpose: PasswordTokenPurpose, now: Date = new Date()): Date {
  return new Date(now.getTime() + PASSWORD_TOKEN_TTL_HOURS[purpose] * 60 * 60 * 1000);
}
