import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CreateUserSchema, UpdateUserSchema, normalizeCityForRole } from "../userValidation";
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
