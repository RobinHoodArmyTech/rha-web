import { z } from "zod";
import { ADMIN_ROLES, Role } from "@/core/config/constants";

/**
 * Admin-space user management (SysAdmin / Founder only).
 *
 * City rule: non-admin roles are scoped to a single city (see signup visibility),
 * so they MUST have one. Admin roles see every city, so their cityId is forced
 * to null — `normalizeCityForRole` is the single place that rule lives.
 */

export const roleRequiresCity = (role: Role) => !ADMIN_ROLES.includes(role);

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
      ctx.addIssue({ code: "custom", path: ["cityId"], message: "City is required for this role" });
    }
  })
  .transform((data) => ({ ...data, cityId: normalizeCityForRole(data.roleName, data.cityId) }));

export type CreateUserInput = z.infer<typeof CreateUserSchema>;

/** All fields optional; the role/city rule is applied in the route against the merged result. */
export const UpdateUserSchema = z.object({
  fullName: fullName.optional(),
  email: email.optional(),
  roleName: roleName.optional(),
  cityId,
});

export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;

export function normalizeCityForRole(role: Role, city: number | null | undefined): number | null {
  return roleRequiresCity(role) ? (city ?? null) : null;
}

/** Result of a business-rule check: either the value to use, or a user-facing reason it's not allowed. */
export type RuleResult<T> = { ok: true; value: T } | { ok: false; message: string };

/**
 * Validates an edit against the merged (post-update) state and returns the
 * cityId to persist. Rules:
 *   • an admin can't change their own role (prevents self lock-out);
 *   • city is required for city-scoped roles, and cleared for admin roles.
 */
export function resolveUserUpdate({
  actorId,
  existing,
  data,
}: {
  actorId: number;
  existing: { id: number; roleName: string | null; cityId: number | null };
  data: UpdateUserInput;
}): RuleResult<{ cityId: number | null }> {
  if (existing.id === actorId && data.roleName && data.roleName !== existing.roleName) {
    return { ok: false, message: "You can't change your own role" };
  }
  const finalRole = (data.roleName ?? existing.roleName) as Role | null;
  if (!finalRole) return { ok: false, message: "Role is required" };

  const requestedCity = data.cityId !== undefined ? data.cityId : existing.cityId;
  if (roleRequiresCity(finalRole) && requestedCity == null) {
    return { ok: false, message: "City is required for this role" };
  }
  return { ok: true, value: { cityId: normalizeCityForRole(finalRole, requestedCity) } };
}

/** An admin can't delete their own account. */
export function canDeleteUser(actorId: number, targetId: number): RuleResult<true> {
  return actorId === targetId
    ? { ok: false, message: "You can't delete your own account" }
    : { ok: true, value: true };
}
