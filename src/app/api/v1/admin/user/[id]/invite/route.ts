import { withApiRole } from "@/middleware/apiMiddlewares";
import { ADMIN_ROLES } from "@/core/config/constants";
import { ApiResponse, ApiError } from "@/core/apiResponse";
import { getAdminUserById } from "@/core/services/backend/user/userService";
import { adminAppUrl, sendPasswordLink } from "@/core/services/backend/user/passwordLinkService";
import { parseUserId } from "../../utils";

/**
 * POST /api/v1/admin/user/:id/invite — email the user a one-time link.
 * Invite if they've never signed in; otherwise a reset, which immediately
 * disables their current password and signs them out everywhere.
 */
export const POST = withApiRole(...ADMIN_ROLES)(async (request, context) => {
  const userId = await parseUserId(context);
  const user = await getAdminUserById(userId);
  if (!user) throw new ApiError(404, "User not found");

  try {
    const result = await sendPasswordLink(user, adminAppUrl(new URL(request.url).origin));
    const message = result.purpose === "reset" ? `Reset link sent to ${user.email}` : `Invite sent to ${user.email}`;
    return ApiResponse.success({ data: result, message });
  } catch (err) {
    console.error("Failed to send password link", err);
    throw new ApiError(502, `Couldn't send the email to ${user.email}. Try again, or use Generate password.`);
  }
});
