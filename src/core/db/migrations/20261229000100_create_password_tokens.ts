import type { Knex } from "knex";

/**
 * One-time links for setting a password (invite) or resetting it (reset).
 * Only a SHA-256 hash of the token is stored, so a database leak exposes no
 * usable links. Single use (`usedAt`); issuing a new link voids older ones.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("password_tokens", (table) => {
    table.increments("id").primary();
    table.integer("userId").unsigned().notNullable();
    table.string("tokenHash", 64).notNullable().unique();
    table.string("purpose", 16).notNullable();
    table.timestamp("expiresAt").notNullable();
    table.timestamp("usedAt").nullable();
    table.timestamp("createdAt").defaultTo(knex.fn.now()).notNullable();

    table.foreign("userId").references("users.id").onDelete("CASCADE");
    table.index(["userId"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("password_tokens");
}
