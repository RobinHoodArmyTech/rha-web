import type { Knex } from "knex";

/**
 * users.sessionVersion — bumped whenever a user's existing sessions must end
 * (password reset/set, role or city change, account deletion). Login tokens
 * carry the version they were issued with; a mismatch is treated as signed out.
 */
const TABLE_NAME = "users";
const COLUMN = "sessionVersion";

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasColumn(TABLE_NAME, COLUMN))) {
    await knex.schema.alterTable(TABLE_NAME, (table) => {
      table.integer(COLUMN).unsigned().notNullable().defaultTo(0);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasColumn(TABLE_NAME, COLUMN)) {
    await knex.schema.alterTable(TABLE_NAME, (table) => {
      table.dropColumn(COLUMN);
    });
  }
}
