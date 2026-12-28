import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GENERATED_PASSWORD_LENGTH, generatePassword, hashPassword, verifyPassword } from "../password";

describe("generatePassword", () => {
  it("produces passwords of the default length from the unambiguous alphabet", () => {
    for (let i = 0; i < 200; i++) {
      const pw = generatePassword();
      assert.equal(pw.length, GENERATED_PASSWORD_LENGTH);
      assert.match(pw, /^[A-HJ-NP-Za-km-z2-9]+$/);
    }
  });

  it("meets the login minimum length and honours a custom length", () => {
    assert.ok(GENERATED_PASSWORD_LENGTH >= 8);
    assert.equal(generatePassword(32).length, 32);
  });

  it("does not repeat", () => {
    const seen = new Set(Array.from({ length: 500 }, () => generatePassword()));
    assert.equal(seen.size, 500);
  });

  it("round-trips through hash/verify", async () => {
    const pw = generatePassword();
    const hash = await hashPassword(pw);
    assert.equal(await verifyPassword(pw, hash), true);
    assert.equal(await verifyPassword(pw + "x", hash), false);
  });
});
