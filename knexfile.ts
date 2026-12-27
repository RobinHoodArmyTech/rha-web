import { loadEnvConfig } from "@next/env";
import type { Knex } from "knex";

// Use Next.js's env loader so standalone scripts and Knex CLI load the exact
// same .env* precedence and variable-expansion rules as `next dev` / `next start`.
if (!process.env.__NEXT_PROCESSED_ENV) {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
}

const config: Knex.Config = {
  client: "mysql2",
  connection: process.env.DATABASE_URL,
  migrations: {
    directory: "./src/core/db/migrations",
    extension: "ts",
  },
  seeds: {
    directory: "./src/core/db/seeds",
    extension: "ts",
  },
};

export default config;
