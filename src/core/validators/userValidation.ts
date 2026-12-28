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
