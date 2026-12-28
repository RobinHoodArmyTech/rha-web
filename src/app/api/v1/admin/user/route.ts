import { withApiRole } from "@/middleware/apiMiddlewares";
import { ADMIN_ROLES } from "@/core/config/constants";
import { ApiResponse, ApiError } from "@/core/apiResponse";
import { CreateUserSchema } from "@/core/validators/userValidation";
import { generatePassword, hashPassword } from "@/lib/password";
import { createAdminUser, getUserByEmail, listAdminUsers } from "@/core/services/backend/user/userService";
import { isDuplicateEntryError } from "./utils";

/** GET /api/v1/admin/user — list admin-space users (no password hashes). */
export const GET = withApiRole(...ADMIN_ROLES)(async () => {
  const rows = await listAdminUsers();
  return ApiResponse.success({ data: rows });
});

/**
 * POST /api/v1/admin/user — create a user with a system-generated password.
 * The plain password is returned ONCE in the response for the admin to share;
 * only its hash is stored.
 */
export const POST = withApiRole(...ADMIN_ROLES)(async (request) => {
  const body = await request.json().catch(() => ({}));
  const data = CreateUserSchema.parse(body);

  if (await getUserByEmail(data.email)) {
    throw new ApiError(409, "A user with this email already exists");
  }

  const password = generatePassword();
  const passwordHash = await hashPassword(password);

  try {
    const user = await createAdminUser({ ...data, passwordHash });
    if (!user) throw new ApiError(500, "Failed to create user");
    return ApiResponse.success({ data: { user, password }, message: "User created" });
  } catch (err) {
    if (isDuplicateEntryError(err)) throw new ApiError(409, "A user with this email already exists");
    throw err;
  }
});
