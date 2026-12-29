/**
 * Harness for API integration tests that call route handlers directly against a
 * real MySQL database (full stack: auth cookie → validation → service → DB).
 *
 * Opt-in only — these tests write to the database, so they're skipped unless
 * RUN_DB_TESTS=1 (CI has no database). Run locally against a throwaway DB:
 *
 *   npm run db:migrate && npm run db:seed
 *   npm run test:db
 *
 * IMPORTANT: route modules read env (JWT_SECRET, DATABASE_URL) at import time, so
 * test files must import this harness first and load routes with `await import()`
 * inside `before()`.
 */
import { loadEnvConfig } from "@next/env";
import { NextRequest } from "next/server";

loadEnvConfig(process.cwd(), true);
// Never send real email from tests; emails are captured in `memoryOutbox`.
process.env.EMAIL_TRANSPORT ??= "memory";

export const dbTestsEnabled = process.env.RUN_DB_TESTS === "1";
/** Pass as the `skip` option of `describe` so suites are reported as skipped, not silently absent. */
export const skipUnlessDb = dbTestsEnabled ? false : "set RUN_DB_TESTS=1 to run database integration tests";

/** Unique per run so parallel/aborted runs never collide; use in emails/names and clean up by it. */
export const RUN_ID = `itest${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export interface TestSession {
  userId: number;
  roleName: string;
  cityId?: number | null;
  email?: string;
  /** Defaults to the user's current DB value so the session isn't treated as revoked. */
  sessionVersion?: number;
}

const AUTH_COOKIE = "rha-auth-token";

/** Builds a request carrying a signed staff session cookie (or none, for unauthenticated calls). */
export async function apiRequest(
  path: string,
  { method = "GET", body, session }: { method?: string; body?: unknown; session?: TestSession } = {},
): Promise<NextRequest> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (session) {
    const { signToken } = await import("@/lib/jwt");
    const sessionVersion = session.sessionVersion ?? (await currentSessionVersion(session.userId));
    const token = await signToken({
      userId: session.userId,
      roleId: 1,
      roleName: session.roleName as never,
      email: session.email ?? `${RUN_ID}.actor@itest.rha.test`,
      cityId: session.cityId ?? null,
      cityName: null,
      sessionVersion,
    } as Parameters<typeof signToken>[0]);
    headers.set("Cookie", `${AUTH_COOKIE}=${token}`);
  }
  return new NextRequest(new URL(path, "http://localhost"), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Reads `users.sessionVersion`, tolerating databases where the column doesn't exist yet. */
async function currentSessionVersion(userId: number): Promise<number> {
  const { db } = await import("@/core/db");
  const row = await db("users").where({ id: userId }).first();
  return Number(row?.sessionVersion ?? 0);
}

/**
 * Inserts a real user with the given role (email `${RUN_ID}.<tag>@itest.rha.test`)
 * and returns a session for it. Sessions must belong to real users, since auth
 * checks the user still exists. Remove with `deleteTestUsers()`.
 */
export async function createTestUser(roleName: string, { cityId = null, tag = roleName }: { cityId?: number | null; tag?: string } = {}): Promise<TestSession> {
  const { db } = await import("@/core/db");
  const role = await db("roles").where({ roleName }).first("id");
  if (!role) throw new Error(`Role "${roleName}" is not seeded`);
  const email = `${RUN_ID}.${tag.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}@itest.rha.test`;
  const [userId] = await db("users").insert({ fullName: `Test ${roleName}`, email, password: "!", cityId });
  await db("user_roles").insert({ userId, roleId: role.id });
  return { userId: Number(userId), roleName, cityId, email };
}

/** Deletes every user created in this run (by RUN_ID email), with their roles. */
export async function deleteTestUsers(): Promise<void> {
  const { db } = await import("@/core/db");
  const ids = await db("users").where("email", "like", `${RUN_ID}.%`).pluck("id");
  if (ids.length === 0) return;
  await db("user_roles").whereIn("userId", ids).delete();
  await db("users").whereIn("id", ids).delete();
}

/** Second argument for dynamic route handlers, e.g. `routeContext({ id: "5" })`. */
export const routeContext = (params: Record<string, string>) => ({ params: Promise.resolve(params) });

export async function readJson<T = { success: boolean; message: string; data: unknown }>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** Closes the shared Knex pool so the test process can exit. Call in the root `after()`. */
export async function closeDb(): Promise<void> {
  const { db } = await import("@/core/db");
  await db.destroy();
}
