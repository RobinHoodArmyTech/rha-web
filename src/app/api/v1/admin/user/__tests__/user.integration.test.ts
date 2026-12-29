// Harness must load first: it initialises env before any route/DB module is imported.
import {
  RUN_ID,
  apiRequest,
  closeDb,
  createTestUser,
  deleteTestUsers,
  readJson,
  routeContext,
  skipUnlessDb,
  type TestSession,
} from "@/test/apiTestHarness";
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { Role } from "@/core/config/constants";

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
type User = { id: number; email: string; cityId: number | null; roleName: string };
type Created = { user: User; invite?: { ok: boolean; purpose?: string; error?: string } };

describe("Admin user management API (DB integration)", { skip: skipUnlessDb }, () => {
  let list: Handler, create: Handler, patch: Handler, remove: Handler, generatePw: Handler;
  let inviteOne: Handler, inviteMany: Handler, checkLink: Handler, setPassword: Handler, login: Handler;
  let db: typeof import("@/core/db").db;
  let outbox: typeof import("@/core/services/backend/email/emailService").memoryOutbox;
  let verifyPassword: typeof import("@/lib/password").verifyPassword;
  let cityId: number;
  let admin: TestSession;

  const email = (tag: string) => `${RUN_ID}.${tag}@itest.rha.test`;
  const ctx = (id: number) => routeContext({ id: String(id) });
  const post = (path: string, body: unknown, session?: TestSession) => apiRequest(path, { method: "POST", body, session });

  async function createUser(body: Record<string, unknown>, session: TestSession = admin) {
    return create(await post("/api/v1/admin/user", body, session));
  }
  async function createRep(tag: string, extra: Record<string, unknown> = {}): Promise<Created> {
    const res = await createUser({ fullName: `Rep ${tag}`, email: email(tag), roleName: Role.CityRep, cityId, ...extra });
    assert.equal(res.status, 200);
    return (await readJson<{ data: Created }>(res)).data;
  }
  /** Session for an existing user, pinned to their sessionVersion right now (like a real login). */
  async function sessionFor(user: User): Promise<TestSession> {
    const { sessionVersion } = await db("users").where({ id: user.id }).first("sessionVersion");
    return { userId: user.id, roleName: user.roleName, cityId: user.cityId, email: user.email, sessionVersion };
  }
  /** Any authenticated call works as a probe: 401 means the session was revoked. */
  async function probe(session: TestSession) {
    return (await list(await apiRequest("/api/v1/admin/user", { session }))).status;
  }
  function tokenSentTo(to: string): string {
    const mail = [...outbox].reverse().find((m) => m.to === to);
    assert.ok(mail, `no email sent to ${to}`);
    const match = mail.html.match(/set-password\?token=([A-Za-z0-9_%-]+)/);
    assert.ok(match, "email has no set-password link");
    return decodeURIComponent(match[1]);
  }
  async function loginStatus(userEmail: string, password: string) {
    const req = new NextRequest("http://localhost/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: userEmail, password }),
    });
    return (await login(req)).status;
  }

  before(async () => {
    ({ db } = await import("@/core/db"));
    ({ memoryOutbox: outbox } = await import("@/core/services/backend/email/emailService"));
    ({ verifyPassword } = await import("@/lib/password"));
    const load = async (path: Promise<unknown>) => (await path) as Record<string, Handler>;
    ({ GET: list, POST: create } = await load(import("../route")));
    ({ PATCH: patch, DELETE: remove } = await load(import("../[id]/route")));
    ({ POST: generatePw } = await load(import("../[id]/password/route")));
    ({ POST: inviteOne } = await load(import("../[id]/invite/route")));
    ({ POST: inviteMany } = await load(import("../invite/route")));
    ({ GET: checkLink, POST: setPassword } = await load(import("../../../auth/set-password/route")));
    ({ POST: login } = await load(import("../../../auth/login/route")));

    cityId = (await db("cities").first("id")).id;
    // The acting admin is a real user so the self-edit/delete rules can be exercised.
    admin = await createTestUser(Role.SysAdmin, { tag: "actor" });
  });

  beforeEach(() => {
    outbox.length = 0;
  });

  after(async () => {
    await deleteTestUsers(); // password_tokens cascade
    await closeDb();
  });

  describe("access control", () => {
    it("returns 401 without a session or for a deleted user, and 403 for non-admin roles", async () => {
      assert.equal((await list(await apiRequest("/api/v1/admin/user"))).status, 401);
      assert.equal(await probe({ userId: 999999999, roleName: Role.SysAdmin, sessionVersion: 0 }), 401);

      const rep = await createTestUser(Role.CityRep, { cityId });
      assert.equal(await probe(rep), 403);
      assert.equal((await createUser({ fullName: "X", email: email("x"), roleName: Role.SysAdmin }, rep)).status, 403);
      assert.equal((await inviteOne(await post(`/api/v1/admin/user/${admin.userId}/invite`, {}, rep), ctx(admin.userId))).status, 403);
      assert.equal((await inviteMany(await post("/api/v1/admin/user/invite", { userIds: [admin.userId] }, rep))).status, 403);
    });
  });

  describe("create + list", () => {
    it("creates a user nobody knows the password for, without emailing by default", async () => {
      const res = await createUser({ fullName: "Quiet", email: email("quiet"), roleName: Role.CityRep, cityId });
      const body = await readJson<{ data: Record<string, unknown> }>(res);
      assert.equal(res.status, 200);
      assert.equal("password" in body.data, false);
      assert.equal(body.data.invite, undefined);
      assert.equal(outbox.length, 0);
    });

    it("normalises email, allows admin roles without a city, and rejects duplicates with 409", async () => {
      const res = await createUser({ fullName: "Adm", email: `  ${email("ADM").toUpperCase()} `, roleName: Role.Founder });
      const { user } = (await readJson<{ data: Created }>(res)).data;
      assert.equal(user.email, email("adm").toLowerCase());
      assert.equal(user.cityId, null);
      const dup = await createUser({ fullName: "Dup", email: email("adm"), roleName: Role.Founder });
      assert.equal(dup.status, 409);
    });

    it("requires a city for City Reps only", async () => {
      const rep = await createUser({ fullName: "NoCity", email: email("nocity"), roleName: Role.CityRep });
      assert.equal(rep.status, 400);
      const growth = await createUser({ fullName: "Growth", email: email("growth"), roleName: Role.GrowthRep });
      assert.equal(growth.status, 200);
    });

    it("lists users with access fields and without password hashes", async () => {
      const res = await list(await apiRequest("/api/v1/admin/user", { session: admin }));
      const { data } = await readJson<{ data: Record<string, unknown>[] }>(res);
      const me = data.find((u) => u.email === admin.email);
      assert.ok(me);
      assert.ok(["passwordSetAt", "pendingLinkExpiresAt", "lastLinkSentAt"].every((k) => k in me));
      assert.ok(data.every((u) => !("password" in u)));
    });
  });

  describe("invite → set password → sign in", () => {
    it("emails an invite on create; the link sets a password once and expires after use", async () => {
      const { user, invite } = await createRep("invitee", { sendInvite: true });
      assert.deepEqual([invite?.ok, invite?.purpose], [true, "invite"]);
      const token = tokenSentTo(user.email);

      const check = await checkLink(await apiRequest(`/api/v1/auth/set-password?token=${encodeURIComponent(token)}`));
      assert.equal(check.status, 200);
      assert.equal((await readJson<{ data: { email: string; purpose: string } }>(check)).data.purpose, "invite");

      assert.equal(await loginStatus(user.email, "Welcome-2027"), 401);
      assert.equal((await setPassword(await post("/api/v1/auth/set-password", { token, password: "Welcome-2027" }))).status, 200);
      assert.equal(await loginStatus(user.email, "Welcome-2027"), 200);

      // One-time: reusing the link fails.
      assert.equal((await setPassword(await post("/api/v1/auth/set-password", { token, password: "Another-2027" }))).status, 400);
      assert.equal((await checkLink(await apiRequest(`/api/v1/auth/set-password?token=${token}`))).status, 400);
    });

    it("rejects expired, unknown and too-short inputs", async () => {
      const { user } = await createRep("expired", { sendInvite: true });
      const token = tokenSentTo(user.email);
      await db("password_tokens").where({ userId: user.id }).update({ expiresAt: new Date(Date.now() - 1000) });
      assert.equal((await setPassword(await post("/api/v1/auth/set-password", { token, password: "Welcome-2027" }))).status, 400);
      assert.equal((await setPassword(await post("/api/v1/auth/set-password", { token: "x".repeat(43), password: "Welcome-2027" }))).status, 400);
      assert.equal((await setPassword(await post("/api/v1/auth/set-password", { token: "x".repeat(43), password: "short" }))).status, 400);
    });

    it("re-inviting replaces the previous unused link", async () => {
      const { user } = await createRep("reinvite", { sendInvite: true });
      const first = tokenSentTo(user.email);
      assert.equal((await inviteOne(await post(`/api/v1/admin/user/${user.id}/invite`, {}, admin), ctx(user.id))).status, 200);
      const second = tokenSentTo(user.email);
      assert.notEqual(first, second);
      assert.equal((await checkLink(await apiRequest(`/api/v1/auth/set-password?token=${first}`))).status, 400);
      assert.equal((await checkLink(await apiRequest(`/api/v1/auth/set-password?token=${second}`))).status, 200);
    });
  });

  describe("reset link for an active user", () => {
    it("disables the old password and signs them out immediately", async () => {
      const { user } = await createRep("reset", { sendInvite: true });
      await setPassword(await post("/api/v1/auth/set-password", { token: tokenSentTo(user.email), password: "Original-2027" }));
      const oldSession = await sessionFor(user);
      assert.equal(await probe(oldSession), 403); // signed in (City Rep → 403, not 401)

      const res = await inviteOne(await post(`/api/v1/admin/user/${user.id}/invite`, {}, admin), ctx(user.id));
      assert.equal((await readJson<{ data: { purpose: string } }>(res)).data.purpose, "reset");
      assert.equal(await probe(oldSession), 401);
      assert.equal(await loginStatus(user.email, "Original-2027"), 401);

      await setPassword(await post("/api/v1/auth/set-password", { token: tokenSentTo(user.email), password: "Rotated-2027" }));
      assert.equal(await loginStatus(user.email, "Rotated-2027"), 200);
    });
  });

  describe("bulk invites", () => {
    it("reports unknown ids as failures and sends the rest", async () => {
      const a = (await createRep("bulk-a")).user;
      const b = (await createRep("bulk-b")).user;
      const res = await inviteMany(await post("/api/v1/admin/user/invite", { userIds: [a.id, b.id, 999999999] }, admin));
      const { data } = await readJson<{ data: { sent: number; failed: number; results: { userId: number; ok: boolean }[] } }>(res);
      assert.deepEqual([data.sent, data.failed], [2, 1]);
      assert.equal(data.results.find((r) => r.userId === 999999999)?.ok, false);
      assert.deepEqual(outbox.map((m) => m.to).sort(), [a.email, b.email].sort());
    });

    it("rejects empty and oversized batches", async () => {
      assert.equal((await inviteMany(await post("/api/v1/admin/user/invite", { userIds: [] }, admin))).status, 400);
      const tooMany = Array.from({ length: 51 }, (_, i) => i + 1);
      assert.equal((await inviteMany(await post("/api/v1/admin/user/invite", { userIds: tooMany }, admin))).status, 400);
    });
  });

  describe("edit", () => {
    it("updates name and role, keeping the city, and signs the user out", async () => {
      const { user } = await createRep("promote");
      const before = await sessionFor(user);
      const res = await patch(
        await apiRequest(`/api/v1/admin/user/${user.id}`, { method: "PATCH", body: { fullName: "Promoted", roleName: Role.Founder }, session: admin }),
        ctx(user.id),
      );
      const { data } = await readJson<{ data: { fullName: string; roleName: string; cityId: number | null } }>(res);
      assert.deepEqual([data.fullName, data.roleName, data.cityId], ["Promoted", Role.Founder, cityId]);
      assert.equal(await probe(before), 401);
    });

    it("keeps sessions on a name-only edit", async () => {
      const { user } = await createRep("rename");
      const before = await sessionFor(user);
      await patch(await apiRequest(`/api/v1/admin/user/${user.id}`, { method: "PATCH", body: { fullName: "Renamed" }, session: admin }), ctx(user.id));
      assert.equal(await probe(before), 403);
    });

    it("rejects changing your own role, an email clash, and an unknown user", async () => {
      const self = await patch(
        await apiRequest(`/api/v1/admin/user/${admin.userId}`, { method: "PATCH", body: { roleName: Role.Founder }, session: admin }),
        ctx(admin.userId),
      );
      assert.equal(self.status, 400);

      const { user } = await createRep("clash");
      const clash = await patch(
        await apiRequest(`/api/v1/admin/user/${user.id}`, { method: "PATCH", body: { email: admin.email }, session: admin }),
        ctx(user.id),
      );
      assert.equal(clash.status, 409);

      const missing = await patch(
        await apiRequest("/api/v1/admin/user/999999999", { method: "PATCH", body: { fullName: "X" }, session: admin }),
        ctx(999999999),
      );
      assert.equal(missing.status, 404);
    });
  });

  describe("generate password (fallback)", () => {
    it("replaces the password and signs the user out", async () => {
      const { user } = await createRep("pw");
      const before = await sessionFor(user);
      const res = await generatePw(await post(`/api/v1/admin/user/${user.id}/password`, {}, admin), ctx(user.id));
      const { password } = (await readJson<{ data: { password: string } }>(res)).data;
      const stored = (await db("users").where({ id: user.id }).first("password")).password;
      assert.ok(await verifyPassword(password, stored));
      assert.equal(await probe(before), 401);
    });
  });

  describe("delete", () => {
    it("blocks self-deletion", async () => {
      const res = await remove(await apiRequest(`/api/v1/admin/user/${admin.userId}`, { method: "DELETE", session: admin }), ctx(admin.userId));
      assert.equal(res.status, 400);
    });

    it("deletes the user, their role and links, ends their session, then 404s on repeat", async () => {
      const { user } = await createRep("del", { sendInvite: true });
      const before = await sessionFor(user);
      const del = () => apiRequest(`/api/v1/admin/user/${user.id}`, { method: "DELETE", session: admin });
      assert.equal((await remove(await del(), ctx(user.id))).status, 200);
      assert.equal(await db("user_roles").where({ userId: user.id }).first(), undefined);
      assert.equal(await db("password_tokens").where({ userId: user.id }).first(), undefined);
      assert.equal(await probe(before), 401);
      assert.equal((await remove(await del(), ctx(user.id))).status, 404);
    });
  });
});
