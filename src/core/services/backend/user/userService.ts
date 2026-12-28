import { db } from "@/core/db";

export interface UserRow {
  id: number;
  fullName: string;
  email: string;
  password: string;
  cityId: number | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserRoleRow {
  id: number;
  userId: number;
  roleId: number;
  createdAt: Date;
}

export async function getUserByEmail(email: string): Promise<UserRow | undefined> {
  return db("users").where({ email }).first();
}

export async function getUserById(id: number): Promise<UserRow | undefined> {
  return db("users").where({ id }).first();
}

export async function updateUserPassword(id: number, password: string): Promise<void> {
  await db("users").where({ id }).update({ password, updatedAt: db.fn.now() });
}

export interface UserRoleWithName extends UserRoleRow {
  roleName: string;
}

export async function getUserRoleByUserId(userId: number): Promise<UserRoleWithName | undefined> {
  return db("user_roles")
    .join("roles", "user_roles.roleId", "roles.id")
    .where({ userId })
    .select("user_roles.*", "roles.roleName")
    .first();
}

export async function updateLastLogin(userId: number): Promise<void> {
  await db("users").where({ id: userId }).update({ lastLoginAt: db.fn.now() });
}

// ---------------------------------------------------------------------------
// Admin-space user management (SysAdmin / Founder). Never returns password hashes.
// ---------------------------------------------------------------------------

export interface AdminUserListItem {
  id: number;
  fullName: string;
  email: string;
  cityId: number | null;
  cityName: string | null;
  roleName: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

function adminUserQuery() {
  return db("users")
    .leftJoin("user_roles", "user_roles.userId", "users.id")
    .leftJoin("roles", "roles.id", "user_roles.roleId")
    .leftJoin("cities", "cities.id", "users.cityId")
    .select(
      "users.id",
      "users.fullName",
      "users.email",
      "users.cityId",
      "cities.cityName",
      "roles.roleName",
      "users.lastLoginAt",
      "users.createdAt",
    );
}

export async function listAdminUsers(): Promise<AdminUserListItem[]> {
  return adminUserQuery().orderBy("users.fullName", "asc");
}

export async function getAdminUserById(id: number): Promise<AdminUserListItem | undefined> {
  return adminUserQuery().where("users.id", id).first();
}

async function getRoleIdByName(roleName: string): Promise<number> {
  const role = await db("roles").where({ roleName }).first();
  if (!role) throw new Error(`Role "${roleName}" is not seeded`);
  return role.id;
}

export async function createAdminUser(data: {
  fullName: string;
  email: string;
  passwordHash: string;
  roleName: string;
  cityId: number | null;
}): Promise<AdminUserListItem | undefined> {
  const roleId = await getRoleIdByName(data.roleName);
  const id = await db.transaction(async (trx) => {
    const [userId] = await trx("users").insert({
      fullName: data.fullName,
      email: data.email,
      password: data.passwordHash,
      cityId: data.cityId,
    });
    await trx("user_roles").insert({ userId, roleId });
    return userId as number;
  });
  return getAdminUserById(id);
}

export async function updateAdminUser(
  id: number,
  data: { fullName?: string; email?: string; cityId?: number | null; roleName?: string },
): Promise<AdminUserListItem | undefined> {
  const { roleName, ...userFields } = data;
  const roleId = roleName ? await getRoleIdByName(roleName) : undefined;
  await db.transaction(async (trx) => {
    await trx("users").where({ id }).update({ ...userFields, updatedAt: trx.fn.now() });
    if (roleId !== undefined) {
      // One role per user — replace whatever is there.
      await trx("user_roles").where({ userId: id }).delete();
      await trx("user_roles").insert({ userId: id, roleId });
    }
  });
  return getAdminUserById(id);
}

/** user_roles rows cascade on delete. Returns the number of users removed. */
export async function deleteAdminUser(id: number): Promise<number> {
  return db("users").where({ id }).delete();
}
