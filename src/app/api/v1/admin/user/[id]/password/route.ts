import { withApiRole } from "@/middleware/apiMiddlewares";
import { ADMIN_ROLES } from "@/core/config/constants";
import { ApiResponse, ApiError } from "@/core/apiResponse";
import { generatePassword, hashPassword } from "@/lib/password";
import { getUserById, updateUserPassword } from "@/core/services/backend/user/userService";
import { parseUserId } from "../../utils";

/**
 * POST /api/v1/admin/user/:id/password — set a new system-generated password
 * for the user. The old password stops working immediately; the new one is
 * returned ONCE for the admin to share.
 */
export const POST = withApiRole(...ADMIN_ROLES)(async (_request, context) => {
  const userId = await parseUserId(context);
  const user = await getUserById(userId);
  if (!user) throw new ApiError(404, "User not found");

  const password = generatePassword();
  await updateUserPassword(userId, await hashPassword(password));

  return ApiResponse.success({ data: { password }, message: "Password updated" });
});
