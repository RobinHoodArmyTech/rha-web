import { withApiHandler } from "@/middleware/apiMiddlewares";
import { ApiError, ApiResponse } from "@/core/apiResponse";
import { setPasswordSchema } from "@/core/validators/auth";
import { hashPassword } from "@/lib/password";
import { consumePasswordToken, findActivePasswordToken } from "@/core/services/backend/user/passwordTokenService";

const INVALID_LINK = "This link is invalid or has expired. Ask an administrator to send you a new one.";

/** GET /api/v1/auth/set-password?token=… — check a link before showing the form (public). */
export const GET = withApiHandler(async (request) => {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const active = token ? await findActivePasswordToken(token) : undefined;
  if (!active) throw new ApiError(400, INVALID_LINK);
  return ApiResponse.success({
    data: { fullName: active.fullName, email: active.email, purpose: active.purpose },
  });
});

/** POST /api/v1/auth/set-password — set a password from a one-time link (public). Ends existing sessions. */
export const POST = withApiHandler(async (request) => {
  const { token, password } = setPasswordSchema.parse(await request.json().catch(() => ({})));
  const userId = await consumePasswordToken(token, await hashPassword(password));
  if (!userId) throw new ApiError(400, INVALID_LINK);
  return ApiResponse.success({ message: "Password set. You can now sign in." });
});
