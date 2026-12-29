import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CreateUserSchema,
  UpdateUserSchema,
  canDeleteUser,
  resolveUserUpdate,
} from "../userValidation";
import { Role } from "../../config/constants";

describe("CreateUserSchema", () => {
  const base = { fullName: "  Priya Sharma ", email: " Priya@Example.COM " };

  it("requires a city for City Reps", () => {
    const res = CreateUserSchema.safeParse({ ...base, roleName: Role.CityRep });
    assert.equal(res.success, false);
    assert.ok(res.error?.issues.some((i) => i.path[0] === "cityId"));
  });

  it("accepts a non-admin with a city and normalises name/email", () => {
    const res = CreateUserSchema.parse({ ...base, roleName: Role.CityRep, cityId: 3 });
    assert.deepEqual(res, { fullName: "Priya Sharma", email: "priya@example.com", roleName: Role.CityRep, cityId: 3 });
  });

  it("makes the city optional for every other role, keeping it when given", () => {
    for (const roleName of [Role.SysAdmin, Role.Founder, Role.GrowthRep, Role.Librarian]) {
      assert.equal(CreateUserSchema.parse({ ...base, roleName }).cityId, null, roleName);
      assert.equal(CreateUserSchema.parse({ ...base, roleName, cityId: 3 }).cityId, 3, roleName);
    }
  });

  it("rejects bad email, empty name and unknown role", () => {
    assert.equal(CreateUserSchema.safeParse({ ...base, email: "nope", roleName: Role.SysAdmin }).success, false);
    assert.equal(CreateUserSchema.safeParse({ ...base, fullName: "   ", roleName: Role.SysAdmin }).success, false);
    assert.equal(CreateUserSchema.safeParse({ ...base, roleName: "Hacker" }).success, false);
  });
});

describe("UpdateUserSchema", () => {
  it("allows partial updates and explicit null city", () => {
    assert.deepEqual(UpdateUserSchema.parse({ cityId: null }), { cityId: null });
    assert.deepEqual(UpdateUserSchema.parse({}), {});
  });
});

describe("resolveUserUpdate", () => {
  const rep = { id: 7, roleName: Role.CityRep as string, cityId: 3 };
  const admin = { id: 1, roleName: Role.SysAdmin as string, cityId: null };

  it("blocks admins from changing their own role", () => {
    const res = resolveUserUpdate({ actorId: 1, existing: admin, data: { roleName: Role.Founder } });
    assert.deepEqual(res, { ok: false, message: "You can't change your own role" });
  });

  it("allows self edits that keep the same role", () => {
    const res = resolveUserUpdate({ actorId: 1, existing: admin, data: { roleName: Role.SysAdmin, fullName: "X" } });
    assert.deepEqual(res, { ok: true, value: { cityId: null, endSessions: false } });
  });

  it("validates the city against the merged role", () => {
    // Making someone a City Rep without a city fails…
    assert.equal(resolveUserUpdate({ actorId: 9, existing: admin, data: { roleName: Role.CityRep } }).ok, false);
    // …clearing a City Rep's city fails…
    assert.equal(resolveUserUpdate({ actorId: 9, existing: rep, data: { cityId: null } }).ok, false);
    // …other roles may go without a city, and an untouched city is kept.
    assert.deepEqual(resolveUserUpdate({ actorId: 9, existing: admin, data: { roleName: Role.GrowthRep } }), {
      ok: true,
      value: { cityId: null, endSessions: true },
    });
    assert.deepEqual(resolveUserUpdate({ actorId: 9, existing: rep, data: { roleName: Role.Founder } }), {
      ok: true,
      value: { cityId: 3, endSessions: true },
    });
  });

  it("ends sessions when someone else changes role, city or email", () => {
    const r = { ...rep, email: "rep@x.com" };
    const ends = (data: Parameters<typeof resolveUserUpdate>[0]["data"], actorId = 9) => {
      const res = resolveUserUpdate({ actorId, existing: r, data });
      assert.ok(res.ok);
      return res.value.endSessions;
    };
    assert.equal(ends({ cityId: 4 }), true);
    assert.equal(ends({ email: "new@x.com" }), true);
    assert.equal(ends({ roleName: Role.Librarian }), true);
    // Unchanged values (including a re-cased email) and name-only edits keep sessions.
    assert.equal(ends({ email: "rep@x.com", cityId: 3, roleName: Role.CityRep }), false);
    assert.equal(ends({ fullName: "New Name" }), false);
    // Editing yourself never signs you out.
    assert.equal(ends({ email: "new@x.com" }, 7), false);
  });

  it("requires a role when the user has none", () => {
    const res = resolveUserUpdate({ actorId: 9, existing: { id: 5, roleName: null, cityId: null }, data: {} });
    assert.deepEqual(res, { ok: false, message: "Role is required" });
  });
});

describe("canDeleteUser", () => {
  it("blocks self-deletion only", () => {
    assert.equal(canDeleteUser(1, 1).ok, false);
    assert.equal(canDeleteUser(1, 2).ok, true);
  });
});
