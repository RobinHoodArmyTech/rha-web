import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PASSWORD_TOKEN_TTL_HOURS, createRawToken, hashToken, tokenExpiry } from "../passwordToken";

describe("passwordToken", () => {
  it("creates unique URL-safe tokens", () => {
    const tokens = new Set(Array.from({ length: 50 }, createRawToken));
    assert.equal(tokens.size, 50);
    for (const t of tokens) assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  });

  it("hashes deterministically to 64 hex chars", () => {
    const t = createRawToken();
    assert.equal(hashToken(t), hashToken(t));
    assert.match(hashToken(t), /^[0-9a-f]{64}$/);
    assert.notEqual(hashToken(t), hashToken(createRawToken()));
  });

  it("expires invites after 7 days and resets after 24 hours", () => {
    const now = new Date("2026-12-31T00:00:00Z");
    assert.equal(PASSWORD_TOKEN_TTL_HOURS.invite, 168);
    assert.equal(tokenExpiry("invite", now).toISOString(), "2027-01-07T00:00:00.000Z");
    assert.equal(tokenExpiry("reset", now).toISOString(), "2027-01-01T00:00:00.000Z");
  });
});
