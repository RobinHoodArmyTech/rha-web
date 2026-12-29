import { z } from "zod";

export const loginSchema = z.object({
  email: z.email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** Setting a password from an emailed invite/reset link. */
export const setPasswordSchema = z.object({
  token: z.string().min(20, "Invalid link").max(200, "Invalid link"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128, "Password is too long"),
});

export type SetPasswordInput = z.infer<typeof setPasswordSchema>;
