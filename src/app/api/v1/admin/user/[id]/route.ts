import { withApiRole } from "@/middleware/apiMiddlewares";
import { ADMIN_ROLES } from "@/core/config/constants";
import { ApiResponse, ApiError } from "@/core/apiResponse";
import { UpdateUserSchema, canDeleteUser, resolveUserUpdate } from "@/core/validators/userValidation";
import {
  deleteAdminUser,
  getAdminUserById,
  getUserByEmail,
  updateAdminUser,
} from "@/core/services/backend/user/userService";
import { isDuplicateEntryError, parseUserId } from "../utils";

/**
 * PATCH /api/v1/admin/user/:id — edit name, email, role and city.
 *
 * Admins can't change their own role (prevents locking themselves out).
 * Changing someone's role, city or email signs them out everywhere, since
 * those are carried in the session token; they pick up the change on next login.
 */
export const PATCH = withApiRole(...ADMIN_ROLES)(async (request, context) => {
  const userId = await parseUserId(context);
  const existing = await getAdminUserById(userId);
  if (!existing) throw new ApiError(404, "User not found");

  const body = await request.json().catch(() => ({}));
  const data = UpdateUserSchema.parse(body);

  const rule = resolveUserUpdate({ actorId: request.session.userId, existing, data });
  if (!rule.ok) throw new ApiError(400, rule.message);
  const { cityId, endSessions } = rule.value;

  if (data.email && data.email !== existing.email.toLowerCase()) {
    const clash = await getUserByEmail(data.email);
    if (clash && clash.id !== userId) throw new ApiError(409, "A user with this email already exists");
  }

  try {
    const updated = await updateAdminUser(
      userId,
      { fullName: data.fullName, email: data.email, roleName: data.roleName, cityId },
      { endSessions },
    );
    if (!updated) throw new ApiError(404, "User not found");
    return ApiResponse.success({ data: updated, message: "User updated" });
  } catch (err) {
    if (isDuplicateEntryError(err)) throw new ApiError(409, "A user with this email already exists");
    throw err;
  }
});

/** DELETE /api/v1/admin/user/:id — permanently delete a user. Admins can't delete themselves. */
export const DELETE = withApiRole(...ADMIN_ROLES)(async (request, context) => {
  const userId = await parseUserId(context);
  const rule = canDeleteUser(request.session.userId, userId);
  if (!rule.ok) throw new ApiError(400, rule.message);
  const deleted = await deleteAdminUser(userId);
  if (!deleted) throw new ApiError(404, "User not found");
  return ApiResponse.success({ message: "User deleted" });
});
