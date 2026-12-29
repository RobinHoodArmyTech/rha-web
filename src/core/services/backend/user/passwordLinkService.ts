import { DOMAINS } from "@/core/config/domains";
import { sendEmail } from "@/core/services/backend/email/emailService";
import { passwordLinkEmail } from "@/core/services/backend/email/templates/passwordLinkEmail";
import { generatePassword, hashPassword } from "@/lib/password";
import type { PasswordTokenPurpose } from "@/lib/passwordToken";
import { issuePasswordToken, revokePasswordToken } from "./passwordTokenService";
import { updateUserPassword } from "./userService";

/**
 * Emails a user a one-time link to set their password. Shared by the admin API
 * and the one-time city rep import script.
 *
 *   • Never signed in → "invite" link (7 days). Nothing else changes.
 *   • Has signed in   → "reset" (rotation): the current password and every
 *     session stop working immediately, then a 24h link is emailed.
 */

export interface PasswordLinkRecipient {
  id: number;
  fullName: string;
  email: string;
  lastLoginAt: Date | string | null;
  passwordSetAt?: Date | string | null;
}

export interface PasswordLinkResult {
  userId: number;
  email: string;
  ok: boolean;
  purpose?: PasswordTokenPurpose;
  expiresAt?: Date;
  error?: string;
}

/** Max users per bulk request — keeps each request well inside HTTP timeouts. */
export const PASSWORD_LINK_BATCH_SIZE = 50;

/**
 * Base URL of the admin site, used to build emailed links.
 * ADMIN_APP_URL overrides; production uses the admin domain (root-mapped by the
 * domain resolver); dev falls back to the request origin + /sites/admin.
 */
export function adminAppUrl(requestOrigin?: string): string {
  const override = process.env.ADMIN_APP_URL?.replace(/\/+$/, "");
  if (override) return override;
  if (process.env.NODE_ENV === "production") return `https://${DOMAINS.admin.hostname}`;
  return `${requestOrigin ?? "http://localhost:3000"}/sites/admin`;
}

export const passwordLinkPurpose = (user: PasswordLinkRecipient): PasswordTokenPurpose =>
  user.lastLoginAt || user.passwordSetAt ? "reset" : "invite";

/** An unknown random password — used for new accounts and when rotating. */
export const unusablePasswordHash = () => hashPassword(generatePassword(32));

export async function sendPasswordLink(user: PasswordLinkRecipient, baseUrl: string): Promise<PasswordLinkResult> {
  const purpose = passwordLinkPurpose(user);
  if (purpose === "reset") {
    await updateUserPassword(user.id, await unusablePasswordHash());
  }

  const { token, expiresAt } = await issuePasswordToken(user.id, purpose);
  const link = `${baseUrl}/set-password?token=${encodeURIComponent(token)}`;
  try {
    await sendEmail({ to: user.email, ...passwordLinkEmail({ purpose, fullName: user.fullName, email: user.email, link }) });
  } catch (err) {
    await revokePasswordToken(token);
    throw err;
  }
  return { userId: user.id, email: user.email, ok: true, purpose, expiresAt };
}

/** Sends links one by one, collecting per-user results instead of stopping at the first failure. */
export async function sendPasswordLinks(
  users: PasswordLinkRecipient[],
  baseUrl: string,
  onProgress?: (result: PasswordLinkResult, index: number) => void,
): Promise<PasswordLinkResult[]> {
  const results: PasswordLinkResult[] = [];
  for (const [index, user] of users.entries()) {
    let result: PasswordLinkResult;
    try {
      result = await sendPasswordLink(user, baseUrl);
    } catch (err) {
      result = { userId: user.id, email: user.email, ok: false, error: err instanceof Error ? err.message : "Failed to send" };
    }
    results.push(result);
    onProgress?.(result, index);
  }
  return results;
}
