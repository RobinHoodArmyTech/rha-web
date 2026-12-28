import { withApiRole } from "@/middleware/apiMiddlewares";
import { ADMIN_ROLES, Role } from "@/core/config/constants";
import { ApiResponse, ApiError } from "@/core/apiResponse";
import { UpdateUserSchema, normalizeCityForRole, roleRequiresCity } from "@/core/validators/userValidation";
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
 * Role/city changes take effect for the edited user on their next login,
 * since role and city are carried in the session token.
 */
export const PATCH = withApiRole(...ADMIN_ROLES)(async (request, context) => {
  const userId = await parseUserId(context);
  const existing = await getAdminUserById(userId);
  if (!existing) throw new ApiError(404, "User not found");

  const body = await request.json().catch(() => ({}));
  const data = UpdateUserSchema.parse(body);

  const isSelf = userId === request.session.userId;
  if (isSelf && data.roleName && data.roleName !== existing.roleName) {
    throw new ApiError(400, "You can't change your own role");
  }

  // Validate the role/city rule against the merged (post-update) state.
  const finalRole = (data.roleName ?? existing.roleName) as Role | null;
  if (!finalRole) throw new ApiError(400, "Role is required");
  const requestedCity = data.cityId !== undefined ? data.cityId : existing.cityId;
  if (roleRequiresCity(finalRole) && requestedCity == null) {
    throw new ApiError(400, "City is required for this role");
  }
  const cityId = normalizeCityForRole(finalRole, requestedCity);

  if (data.email && data.email !== existing.email.toLowerCase()) {
    const clash = await getUserByEmail(data.email);
    if (clash && clash.id !== userId) throw new ApiError(409, "A user with this email already exists");
  }

  try {
    const updated = await updateAdminUser(userId, {
      fullName: data.fullName,
      email: data.email,
      roleName: data.roleName,
      cityId,
    });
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
  if (userId === request.session.userId) {
    throw new ApiError(400, "You can't delete your own account");
  }
  const deleted = await deleteAdminUser(userId);
  if (!deleted) throw new ApiError(404, "User not found");
  return ApiResponse.success({ message: "User deleted" });
});
