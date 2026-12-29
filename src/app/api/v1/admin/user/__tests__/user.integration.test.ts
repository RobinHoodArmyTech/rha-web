// Harness must load first: it initialises env before any route/DB module is imported.
import { RUN_ID, apiRequest, closeDb, readJson, routeContext, skipUnlessDb, type TestSession } from "@/test/apiTestHarness";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Role } from "@/core/config/constants";

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
type Created = { user: { id: number; email: string; cityId: number | null }; password: string };

describe("Admin user management API (DB integration)", { skip: skipUnlessDb }, () => {
  let list: Handler, create: Handler, patch: Handler, remove: Handler, setPassword: Handler;
  let db: typeof import("@/core/db").db;
  let verifyPassword: typeof import("@/lib/password").verifyPassword;
  let cityId: number;
  let admin: TestSession;

  const email = (tag: string) => `${RUN_ID}.${tag}@itest.rha.test`;
  const ctx = (id: number) => routeContext({ id: String(id) });

  async function createUser(body: Record<string, unknown>, session: TestSession = admin) {
    return create(await apiRequest("/api/v1/admin/user", { method: "POST", body, session }));
  }
  async function createRep(tag: string): Promise<Created> {
    const res = await createUser({ fullName: `Rep ${tag}`, email: email(tag), roleName: Role.CityRep, cityId });
    assert.equal(res.status, 200);
    return (await readJson<{ data: Created }>(res)).data;
  }

  before(async () => {
    ({ db } = await import("@/core/db"));
    ({ verifyPassword } = await import("@/lib/password"));
    ({ GET: list, POST: create } = (await import("../route")) as unknown as Record<string, Handler>);
    ({ PATCH: patch, DELETE: remove } = (await import("../[id]/route")) as unknown as Record<string, Handler>);
    ({ POST: setPassword } = (await import("../[id]/password/route")) as unknown as Record<string, Handler>);

    cityId = (await db("cities").first("id")).id;
    // The acting admin is a real user so the self-edit/delete rules can be exercised.
    const res = await createUser(
      { fullName: "Actor", email: email("actor"), roleName: Role.SysAdmin },
      { userId: 1, roleName: Role.SysAdmin },
    );
    const actor = (await readJson<{ data: Created }>(res)).data.user;
    admin = { userId: actor.id, roleName: Role.SysAdmin, email: actor.email };
  });

  after(async () => {
    const ids = await db("users").where("email", "like", `${RUN_ID}.%`).pluck("id");
    await db("user_roles").whereIn("userId", ids).delete();
    await db("users").whereIn("id", ids).delete();
    await closeDb();
  });

  describe("access control", () => {
    it("returns 401 without a session and 403 for non-admin roles", async () => {
      assert.equal((await list(await apiRequest("/api/v1/admin/user"))).status, 401);
      const rep = { userId: 999999, roleName: Role.CityRep, cityId };
      assert.equal((await list(await apiRequest("/api/v1/admin/user", { session: rep }))).status, 403);
      assert.equal((await createUser({ fullName: "X", email: email("x"), roleName: Role.SysAdmin }, rep)).status, 403);
    });
  });

  describe("create + list", () => {
    it("creates a user with a one-time password that verifies against the stored hash", async () => {
      const { user, password } = await createRep("create");
      assert.equal(password.length, 14);
      const stored = await db("users").where({ id: user.id }).first("password");
      assert.ok(await verifyPassword(password, stored.password));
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

    it("lists users without exposing password hashes", async () => {
      const res = await list(await apiRequest("/api/v1/admin/user", { session: admin }));
      const { data } = await readJson<{ data: Record<string, unknown>[] }>(res);
      assert.ok(data.some((u) => u.email === admin.email));
      assert.ok(data.every((u) => !("password" in u)));
    });
  });

  describe("edit", () => {
    it("updates name and role, keeping the city", async () => {
      const { user } = await createRep("promote");
      const res = await patch(
        await apiRequest(`/api/v1/admin/user/${user.id}`, { method: "PATCH", body: { fullName: "Promoted", roleName: Role.Founder }, session: admin }),
        ctx(user.id),
      );
      const { data } = await readJson<{ data: { fullName: string; roleName: string; cityId: number | null } }>(res);
      assert.deepEqual([data.fullName, data.roleName, data.cityId], ["Promoted", Role.Founder, cityId]);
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

  describe("set password", () => {
    it("replaces the password so only the new one works", async () => {
      const { user, password: oldPassword } = await createRep("pw");
      const res = await setPassword(await apiRequest(`/api/v1/admin/user/${user.id}/password`, { method: "POST", session: admin }), ctx(user.id));
      const { password } = (await readJson<{ data: { password: string } }>(res)).data;
      const stored = (await db("users").where({ id: user.id }).first("password")).password;
      assert.ok(await verifyPassword(password, stored));
      assert.equal(await verifyPassword(oldPassword, stored), false);
    });
  });

  describe("delete", () => {
    it("blocks self-deletion", async () => {
      const res = await remove(await apiRequest(`/api/v1/admin/user/${admin.userId}`, { method: "DELETE", session: admin }), ctx(admin.userId));
      assert.equal(res.status, 400);
    });

    it("deletes the user and their role, then 404s on repeat", async () => {
      const { user } = await createRep("del");
      const del = () => apiRequest(`/api/v1/admin/user/${user.id}`, { method: "DELETE", session: admin });
      assert.equal((await remove(await del(), ctx(user.id))).status, 200);
      assert.equal(await db("user_roles").where({ userId: user.id }).first(), undefined);
      assert.equal((await remove(await del(), ctx(user.id))).status, 404);
    });
  });
});
