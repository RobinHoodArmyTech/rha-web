import { z } from "zod";
import { withApiRole } from "@/middleware/apiMiddlewares";
import { ADMIN_ROLES } from "@/core/config/constants";
import { ApiResponse } from "@/core/apiResponse";
import { listAdminUsers } from "@/core/services/backend/user/userService";
import {
  PASSWORD_LINK_BATCH_SIZE,
  adminAppUrl,
  sendPasswordLinks,
} from "@/core/services/backend/user/passwordLinkService";

const BodySchema = z.object({
  userIds: z
    .array(z.number().int().positive())
    .min(1, "Select at least one user")
    .max(PASSWORD_LINK_BATCH_SIZE, `Send at most ${PASSWORD_LINK_BATCH_SIZE} at a time`),
});

/**
 * POST /api/v1/admin/user/invite — send links to several users (one batch).
 * The UI calls this repeatedly in batches. Returns a per-user result so
 * failures can be retried; unknown ids are reported as failures.
 */
export const POST = withApiRole(...ADMIN_ROLES)(async (request) => {
  const { userIds } = BodySchema.parse(await request.json().catch(() => ({})));
  const wanted = new Set(userIds);
  const users = (await listAdminUsers()).filter((u) => wanted.has(u.id));
  const found = new Set(users.map((u) => u.id));

  const results = [
    ...(await sendPasswordLinks(users, adminAppUrl(new URL(request.url).origin))),
    ...userIds.filter((id) => !found.has(id)).map((id) => ({ userId: id, email: "", ok: false, error: "User not found" })),
  ];
  const sent = results.filter((r) => r.ok).length;
  return ApiResponse.success({ data: { results, sent, failed: results.length - sent }, message: `Sent ${sent} email(s)` });
});
