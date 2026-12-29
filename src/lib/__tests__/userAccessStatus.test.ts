import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { needsInvite, userAccessStatus, type UserAccessFields } from "../userAccessStatus";

const at = "2026-12-30T00:00:00Z";
const none: UserAccessFields = { lastLoginAt: null, passwordSetAt: null, pendingLinkExpiresAt: null, lastLinkSentAt: null };

describe("userAccessStatus", () => {
  const cases: [Partial<UserAccessFields>, string, boolean][] = [
    [{}, "not_invited", true],
    [{ lastLinkSentAt: at, pendingLinkExpiresAt: at }, "invited", false],
    [{ lastLinkSentAt: at }, "invite_expired", true],
    [{ passwordSetAt: at, lastLinkSentAt: at }, "active", false],
    [{ lastLoginAt: at }, "active", false],
    [{ lastLoginAt: at, lastLinkSentAt: at, pendingLinkExpiresAt: at }, "reset_sent", false],
  ];
  for (const [fields, status, invite] of cases) {
    it(`${JSON.stringify(fields)} → ${status}`, () => {
      const u = { ...none, ...fields };
      assert.equal(userAccessStatus(u), status);
      assert.equal(needsInvite(u), invite);
    });
  }
});
