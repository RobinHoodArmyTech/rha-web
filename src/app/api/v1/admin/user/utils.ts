import { ApiError } from "@/core/apiResponse";

/** MySQL unique-constraint violation (e.g. users.email) — lets a race on create/update surface as 409. */
export function isDuplicateEntryError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "ER_DUP_ENTRY";
}

/** Parses the `[id]` route param into a positive integer user id. */
export async function parseUserId(context?: { params: Promise<{ id?: string }> }): Promise<number> {
  if (!context) throw new ApiError(400, "Missing user ID");
  const { id } = await context.params;
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0) throw new ApiError(400, "Invalid ID");
  return userId;
}
