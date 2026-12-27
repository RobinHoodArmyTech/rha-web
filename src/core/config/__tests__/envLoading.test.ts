import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

const REPO_ROOT = path.resolve(process.cwd());
const KNEXFILE_PATH = path.join(REPO_ROOT, "knexfile.ts");
const TSX_CLI = path.join(REPO_ROOT, "node_modules", "tsx", "dist", "cli.mjs");

function withTempDir(files: Record<string, string>, fn: (dir: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rha-env-test-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), content, "utf8");
    }
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function buildCleanEnv(
  keys: string[],
  extraEnv: Record<string, string>,
): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env.__NEXT_PROCESSED_ENV;
  delete env.NODE_ENV;
  for (const key of keys) {
    delete env[key];
  }
  return Object.assign(env, extraEnv) as NodeJS.ProcessEnv;
}

function readJsonOutput(run: (outFile: string) => void): Record<string, string | undefined> {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "rha-env-out-"));
  const outFile = path.join(outDir, "result.json");
  try {
    run(outFile);
    return JSON.parse(fs.readFileSync(outFile, "utf8")) as Record<string, string | undefined>;
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

/**
 * Runs a clean subprocess in `cwd` that imports `knexfile.ts` (the same path
 * used by standalone scripts and Knex CLI) and returns selected env vars.
 * Output is written to a temp file so any stdout logging from `@next/env`
 * cannot corrupt the parsed JSON.
 */
function loadViaKnexfile(
  cwd: string,
  keys: string[],
  extraEnv: Record<string, string> = {},
): Record<string, string | undefined> {
  return readJsonOutput((outFile) => {
    const script = `
      import fs from "node:fs";
      import ${JSON.stringify(KNEXFILE_PATH)};
      const keys = ${JSON.stringify(keys)};
      const out = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
      fs.writeFileSync(${JSON.stringify(outFile)}, JSON.stringify(out), "utf8");
    `;

    execFileSync(process.execPath, [TSX_CLI, "-e", script], {
      cwd,
      env: buildCleanEnv(keys, extraEnv),
      stdio: "pipe",
    });
  });
}

/**
 * Runs a clean subprocess in `cwd` using `@next/env` directly (the same loader
 * Next.js invokes on `next dev` / `next start`) and returns selected env vars.
 */
function loadViaNextEnv(
  cwd: string,
  keys: string[],
  extraEnv: Record<string, string> = {},
): Record<string, string | undefined> {
  const isDev = extraEnv.NODE_ENV !== "production";
  return readJsonOutput((outFile) => {
    const script = `
      const fs = require("node:fs");
      const { loadEnvConfig } = require(${JSON.stringify(require.resolve("@next/env"))});
      loadEnvConfig(process.cwd(), ${JSON.stringify(isDev)}, { info() {}, error() {} }, true);
      const keys = ${JSON.stringify(keys)};
      const out = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
      fs.writeFileSync(${JSON.stringify(outFile)}, JSON.stringify(out), "utf8");
    `;

    execFileSync(process.execPath, ["-e", script], {
      cwd,
      env: buildCleanEnv(keys, extraEnv),
      stdio: "pipe",
    });
  });
}

describe("env loading parity between scripts/knexfile and Next.js", () => {
  it("parses escaped $ characters in SMTP_PASSWORD identically across knexfile and Next.js", () => {
    const keys = ["SMTP_PASSWORD", "SMTP_HOST", "SMTP_PORT"];
    withTempDir(
      {
        ".env": [
          "SMTP_HOST=mail.example.com",
          "SMTP_PORT=587",
          "SMTP_PASSWORD='abc\\$FOO_123\\$bar'",
        ].join("\n"),
      },
      (dir) => {
        const scriptEnv = loadViaKnexfile(dir, keys);
        const nextEnv = loadViaNextEnv(dir, keys);

        assert.deepEqual(scriptEnv, nextEnv);
        assert.equal(scriptEnv.SMTP_PASSWORD, "abc$FOO_123$bar");
      },
    );
  });

  it("loads .env.local with higher precedence than .env identically", () => {
    const keys = ["SMTP_HOST", "SMTP_PASSWORD", "DATABASE_URL"];
    withTempDir(
      {
        ".env": [
          "SMTP_HOST=base.example.com",
          "SMTP_PASSWORD='base\\$pass'",
          "DATABASE_URL=mysql://base/db",
        ].join("\n"),
        ".env.local": [
          "SMTP_PASSWORD='local\\$pass'",
          "DATABASE_URL=mysql://local/db",
        ].join("\n"),
      },
      (dir) => {
        const scriptEnv = loadViaKnexfile(dir, keys);
        const nextEnv = loadViaNextEnv(dir, keys);

        assert.deepEqual(scriptEnv, nextEnv);
        assert.equal(scriptEnv.SMTP_HOST, "base.example.com");
        assert.equal(scriptEnv.SMTP_PASSWORD, "local$pass");
        assert.equal(scriptEnv.DATABASE_URL, "mysql://local/db");
      },
    );
  });

  it("loads .env.production when NODE_ENV=production identically", () => {
    const keys = ["SMTP_HOST", "SMTP_PASSWORD"];
    withTempDir(
      {
        ".env": ["SMTP_HOST=default.example.com", "SMTP_PASSWORD='default\\$1'"].join("\n"),
        ".env.production": ["SMTP_HOST=prod.example.com", "SMTP_PASSWORD='prod\\$2'"].join("\n"),
      },
      (dir) => {
        const scriptEnv = loadViaKnexfile(dir, keys, { NODE_ENV: "production" });
        const nextEnv = loadViaNextEnv(dir, keys, { NODE_ENV: "production" });

        assert.deepEqual(scriptEnv, nextEnv);
        assert.equal(scriptEnv.SMTP_HOST, "prod.example.com");
        assert.equal(scriptEnv.SMTP_PASSWORD, "prod$2");
      },
    );
  });

  it("preserves already-set process.env values without overwriting from .env", () => {
    const keys = ["SMTP_HOST", "SMTP_PASSWORD"];
    withTempDir(
      {
        ".env": "SMTP_HOST=from_file.example.com\n",
      },
      (dir) => {
        const preSet = {
          SMTP_HOST: "from_pm2.example.com",
          SMTP_PASSWORD: "from_pm2$RAW_VALUE",
        };
        const scriptEnv = loadViaKnexfile(dir, keys, preSet);
        const nextEnv = loadViaNextEnv(dir, keys, preSet);

        assert.deepEqual(scriptEnv, nextEnv);
        assert.equal(scriptEnv.SMTP_HOST, "from_pm2.example.com");
        assert.equal(scriptEnv.SMTP_PASSWORD, "from_pm2$RAW_VALUE");
      },
    );
  });

  it("does not reload .env files when __NEXT_PROCESSED_ENV is already set", () => {
    const keys = ["SMTP_PASSWORD"];
    withTempDir(
      {
        ".env": "SMTP_PASSWORD='should_not_load'\n",
      },
      (dir) => {
        const scriptEnv = loadViaKnexfile(dir, keys, { __NEXT_PROCESSED_ENV: "true" });
        assert.equal(scriptEnv.SMTP_PASSWORD, undefined);
      },
    );
  });

  it("demonstrates why unescaped $ fails identically under both loaders (regression guard)", () => {
    const keys = ["TEST_UNESCAPED_SECRET", "TEST_ESCAPED_SECRET"];
    withTempDir(
      {
        ".env": "TEST_UNESCAPED_SECRET='abc$UNSET_VAR'\nTEST_ESCAPED_SECRET='abc\\$UNSET_VAR'\n",
      },
      (dir) => {
        const scriptEnv = loadViaKnexfile(dir, keys);
        const nextEnv = loadViaNextEnv(dir, keys);

        assert.deepEqual(scriptEnv, nextEnv);
        assert.equal(scriptEnv.TEST_UNESCAPED_SECRET, "abc");
        assert.equal(scriptEnv.TEST_ESCAPED_SECRET, "abc$UNSET_VAR");
      },
    );
  });
});
