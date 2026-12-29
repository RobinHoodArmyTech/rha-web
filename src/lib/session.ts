import { cookies } from "next/headers";
import { AUTH_COOKIE } from "@/core/config/constants";
import { verifyToken, type JwtPayload } from "@/lib/jwt";
import { isSessionActive } from "@/core/services/backend/user/userService";

/**
 * Reads and verifies the auth cookie for use in server components.
 * Returns the decoded session (incl. roleName for RBAC), or null if the
 * cookie is missing / invalid / expired, or the session was revoked
 * (user deleted, or password/role/city changed since sign-in).
 */
export async function getSession(): Promise<JwtPayload | null> {
  const token = (await cookies()).get(AUTH_COOKIE)?.value;
  if (!token) return null;

  try {
    const session = await verifyToken(token);
    return (await isSessionActive(session)) ? session : null;
  } catch {
    return null;
  }
}
