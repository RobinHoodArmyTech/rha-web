import { z } from "zod";
import { withApiRole } from "@/middleware/apiMiddlewares";
import { ADMIN_ROLES } from "@/core/config/constants";
import { ApiResponse, ApiError } from "@/core/apiResponse";
import { CreateUserSchema } from "@/core/validators/userValidation";
import { createAdminUser, getUserByEmail, listAdminUsers } from "@/core/services/backend/user/userService";
import {
  adminAppUrl,
  sendPasswordLinks,
  unusablePasswordHash,
} from "@/core/services/backend/user/passwordLinkService";
import { isDuplicateEntryError } from "./utils";

/** GET /api/v1/admin/user — list admin-space users (no password hashes). */
export const GET = withApiRole(...ADMIN_ROLES)(async () => {
  const rows = await listAdminUsers();
  return ApiResponse.success({ data: rows });
});

const CreateBodySchema = z.object({ sendInvite: z.boolean().optional() });

/**
 * POST /api/v1/admin/user — create a user. Nobody knows their initial password:
 * they set it from an emailed invite link (`sendInvite: true`, or later from the
 * Users page). If the email fails the user is still created and the error is
 * returned in `invite` so the admin can retry.
 */
export const POST = withApiRole(...ADMIN_ROLES)(async (request) => {
  const body = await request.json().catch(() => ({}));
  const data = CreateUserSchema.parse(body);
  const { sendInvite } = CreateBodySchema.parse(body);

  if (await getUserByEmail(data.email)) {
    throw new ApiError(409, "A user with this email already exists");
  }

  let user;
  try {
    user = await createAdminUser({ ...data, passwordHash: await unusablePasswordHash() });
  } catch (err) {
    if (isDuplicateEntryError(err)) throw new ApiError(409, "A user with this email already exists");
    throw err;
  }
  if (!user) throw new ApiError(500, "Failed to create user");

  const [invite] = sendInvite
    ? await sendPasswordLinks([user], adminAppUrl(new URL(request.url).origin))
    : [undefined];

  return ApiResponse.success({ data: { user, invite }, message: "User created" });
});
