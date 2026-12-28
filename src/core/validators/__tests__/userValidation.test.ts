import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CreateUserSchema,
  UpdateUserSchema,
  canDeleteUser,
  normalizeCityForRole,
  resolveUserUpdate,
} from "../userValidation";
import { Role } from "../../config/constants";

describe("CreateUserSchema", () => {
  const base = { fullName: "  Priya Sharma ", email: " Priya@Example.COM " };

  it("requires a city for non-admin roles", () => {
    for (const roleName of [Role.Librarian, Role.GrowthRep, Role.CityRep]) {
      const res = CreateUserSchema.safeParse({ ...base, roleName });
      assert.equal(res.success, false, roleName);
      assert.ok(res.error?.issues.some((i) => i.path[0] === "cityId"));
    }
  });

  it("accepts a non-admin with a city and normalises name/email", () => {
    const res = CreateUserSchema.parse({ ...base, roleName: Role.CityRep, cityId: 3 });
    assert.deepEqual(res, { fullName: "Priya Sharma", email: "priya@example.com", roleName: Role.CityRep, cityId: 3 });
  });

  it("drops the city for admin roles", () => {
    for (const roleName of [Role.SysAdmin, Role.Founder]) {
      assert.equal(CreateUserSchema.parse({ ...base, roleName, cityId: 3 }).cityId, null);
      assert.equal(CreateUserSchema.parse({ ...base, roleName }).cityId, null);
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

describe("normalizeCityForRole", () => {
  it("keeps city for scoped roles and nulls it for admins", () => {
    assert.equal(normalizeCityForRole(Role.CityRep, 7), 7);
    assert.equal(normalizeCityForRole(Role.Founder, 7), null);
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
    assert.deepEqual(res, { ok: true, value: { cityId: null } });
  });

  it("validates the city against the merged role", () => {
    // Promoting an admin to a scoped role without a city fails…
    assert.equal(resolveUserUpdate({ actorId: 9, existing: admin, data: { roleName: Role.Librarian } }).ok, false);
    // …clearing the city of a scoped user fails…
    assert.equal(resolveUserUpdate({ actorId: 9, existing: rep, data: { cityId: null } }).ok, false);
    // …untouched city is kept, and promoting to admin clears it.
    assert.deepEqual(resolveUserUpdate({ actorId: 9, existing: rep, data: {} }), { ok: true, value: { cityId: 3 } });
    assert.deepEqual(resolveUserUpdate({ actorId: 9, existing: rep, data: { roleName: Role.Founder } }), {
      ok: true,
      value: { cityId: null },
    });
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
