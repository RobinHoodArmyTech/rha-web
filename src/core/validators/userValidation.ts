import { z } from "zod";
import { Role } from "@/core/config/constants";

/**
 * Admin-space user management (SysAdmin / Founder only).
 *
 * City rule: only City Reps must have a city (their account IS the city's account).
 * Every other role may optionally be linked to a city. `roleRequiresCity` is the
 * single place that rule lives — the UI imports it too.
 */

export const CITY_REQUIRED_ROLES: readonly Role[] = [Role.CityRep];
export const roleRequiresCity = (role: Role) => CITY_REQUIRED_ROLES.includes(role);

const CITY_REQUIRED_MESSAGE = "City is required for this role";

const fullName = z.string().trim().min(1, "Full name is required").max(128, "Full name is too long");
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Invalid email address").max(128, "Email is too long"));
const roleName = z.enum(Role, "Invalid role");
const cityId = z.number().int().positive().nullable().optional();

export const CreateUserSchema = z
  .object({ fullName, email, roleName, cityId })
  .superRefine((data, ctx) => {
    if (roleRequiresCity(data.roleName) && data.cityId == null) {
      ctx.addIssue({ code: "custom", path: ["cityId"], message: CITY_REQUIRED_MESSAGE });
    }
  })
  .transform((data) => ({ ...data, cityId: data.cityId ?? null }));

export type CreateUserInput = z.infer<typeof CreateUserSchema>;

/** All fields optional; the role/city rule is applied against the merged result (see resolveUserUpdate). */
export const UpdateUserSchema = z.object({
  fullName: fullName.optional(),
  email: email.optional(),
  roleName: roleName.optional(),
  cityId,
});

export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;

/** Result of a business-rule check: either the value to use, or a user-facing reason it's not allowed. */
export type RuleResult<T> = { ok: true; value: T } | { ok: false; message: string };

/**
 * Validates an edit against the merged (post-update) state and returns the
 * cityId to persist, plus whether the user's sessions must end. Rules:
 *   • an admin can't change their own role (prevents self lock-out);
 *   • a City Rep must end up with a city;
 *   • changing role, city or email ends the user's sessions, since those are
 *     carried in the login token (an admin editing themselves is exempt).
 */
export function resolveUserUpdate({
  actorId,
  existing,
  data,
}: {
  actorId: number;
  existing: { id: number; roleName: string | null; cityId: number | null; email?: string };
  data: UpdateUserInput;
}): RuleResult<{ cityId: number | null; endSessions: boolean }> {
  if (existing.id === actorId && data.roleName && data.roleName !== existing.roleName) {
    return { ok: false, message: "You can't change your own role" };
  }
  const finalRole = (data.roleName ?? existing.roleName) as Role | null;
  if (!finalRole) return { ok: false, message: "Role is required" };

  const finalCity = data.cityId !== undefined ? data.cityId : existing.cityId;
  if (roleRequiresCity(finalRole) && finalCity == null) {
    return { ok: false, message: CITY_REQUIRED_MESSAGE };
  }
  const cityId = finalCity ?? null;
  const changed = (a: unknown, b: unknown) => a !== undefined && a !== b;
  const endSessions =
    existing.id !== actorId &&
    (changed(data.roleName, existing.roleName) ||
      changed(data.cityId, existing.cityId) ||
      changed(data.email, existing.email?.toLowerCase()));
  return { ok: true, value: { cityId, endSessions } };
}

/** An admin can't delete their own account. */
export function canDeleteUser(actorId: number, targetId: number): RuleResult<true> {
  return actorId === targetId
    ? { ok: false, message: "You can't delete your own account" }
    : { ok: true, value: true };
}
