import { db } from "@/core/db";
import { createRawToken, hashToken, tokenExpiry, type PasswordTokenPurpose } from "@/lib/passwordToken";
import { updateUserPassword } from "./userService";

/**
 * Persistence for one-time password links. A user has at most one live link:
 * issuing a new one deletes their unused ones. Used rows are kept (usedAt) as
 * the record of when the user set their password.
 */

export interface ActivePasswordToken {
  userId: number;
  purpose: PasswordTokenPurpose;
  expiresAt: Date;
  fullName: string;
  email: string;
}

/** Creates a link token for the user, voiding any unused ones. Returns the raw token (never stored). */
export async function issuePasswordToken(
  userId: number,
  purpose: PasswordTokenPurpose,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createRawToken();
  const expiresAt = tokenExpiry(purpose);
  await db.transaction(async (trx) => {
    await trx("password_tokens").where({ userId }).whereNull("usedAt").delete();
    await trx("password_tokens").insert({ userId, tokenHash: hashToken(token), purpose, expiresAt });
  });
  return { token, expiresAt };
}

/** Removes a token that couldn't be delivered, so the user isn't shown as invited. */
export async function revokePasswordToken(token: string): Promise<void> {
  await db("password_tokens").where({ tokenHash: hashToken(token) }).whereNull("usedAt").delete();
}

function activeTokenQuery(token: string) {
  return db("password_tokens")
    .join("users", "users.id", "password_tokens.userId")
    .where("password_tokens.tokenHash", hashToken(token))
    .whereNull("password_tokens.usedAt")
    .where("password_tokens.expiresAt", ">", db.fn.now());
}

/** The live token's user, or undefined if the link is unknown, used or expired. */
export async function findActivePasswordToken(token: string): Promise<ActivePasswordToken | undefined> {
  return activeTokenQuery(token)
    .first("password_tokens.userId", "password_tokens.purpose", "password_tokens.expiresAt", "users.fullName", "users.email");
}

/**
 * Sets the user's password from a link — atomically, so a link can't be used twice.
 * Also ends their existing sessions. Returns the userId, or undefined if the link isn't valid.
 */
export async function consumePasswordToken(token: string, passwordHash: string): Promise<number | undefined> {
  return db.transaction(async (trx) => {
    const row = await trx("password_tokens")
      .where({ tokenHash: hashToken(token) })
      .whereNull("usedAt")
      .where("expiresAt", ">", trx.fn.now())
      .forUpdate()
      .first("id", "userId");
    if (!row) return undefined;

    await trx("password_tokens").where({ id: row.id }).update({ usedAt: trx.fn.now() });
    await updateUserPassword(row.userId, passwordHash, trx);
    return row.userId as number;
  });
}
