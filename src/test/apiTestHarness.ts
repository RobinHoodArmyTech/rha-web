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
    const token = await signToken({
      userId: session.userId,
      roleId: 1,
      roleName: session.roleName as never,
      email: session.email ?? `${RUN_ID}.actor@itest.rha.test`,
      cityId: session.cityId ?? null,
      cityName: null,
    });
    headers.set("Cookie", `${AUTH_COOKIE}=${token}`);
  }
  return new NextRequest(new URL(path, "http://localhost"), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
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
