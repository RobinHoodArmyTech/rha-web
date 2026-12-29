import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cityRepFullName, planCityRepImport } from "../cityRepImport";

const city = (id: number, cityEmail: string | null, cityName = `City${id}`) => ({ id, cityName, cityEmail });

describe("planCityRepImport", () => {
  it("creates one normalised City Rep per city email", () => {
    const plan = planCityRepImport([city(1, "  Rha.Pune@Gmail.com ", "Pune")], new Set());
    assert.deepEqual(plan.toCreate, [{ cityId: 1, cityName: "Pune", email: "rha.pune@gmail.com", fullName: "RHA Pune" }]);
  });

  it("skips blank/invalid emails and emails that already have a user", () => {
    const plan = planCityRepImport(
      [city(1, null), city(2, "  "), city(3, "not-an-email"), city(4, "Taken@x.com"), city(5, "new@x.com")],
      new Set(["taken@x.com"]),
    );
    assert.deepEqual(plan.invalid.map((c) => c.id), [1, 2, 3]);
    assert.deepEqual(plan.existing.map((c) => c.id), [4]);
    assert.deepEqual(plan.toCreate.map((c) => c.cityId), [5]);
  });

  it("reports an email shared by several cities instead of guessing the city", () => {
    const plan = planCityRepImport([city(1, "hub@x.com"), city(2, "HUB@x.com"), city(3, "solo@x.com")], new Set());
    assert.deepEqual(plan.shared, [{ email: "hub@x.com", cities: [city(1, "hub@x.com"), city(2, "HUB@x.com")] }]);
    assert.deepEqual(plan.toCreate.map((c) => c.cityId), [3]);
  });

  it("is idempotent: a second run against the created users plans nothing", () => {
    const cities = [city(1, "a@x.com"), city(2, "b@x.com")];
    const first = planCityRepImport(cities, new Set());
    const second = planCityRepImport(cities, new Set(first.toCreate.map((c) => c.email)));
    assert.equal(second.toCreate.length, 0);
    assert.equal(second.existing.length, 2);
  });

  it("names users after their city", () => {
    assert.equal(cityRepFullName("  New Delhi "), "RHA New Delhi");
  });
});
