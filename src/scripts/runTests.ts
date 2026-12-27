import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Cross-platform test runner for Node 20+ (including Ubuntu /bin/sh and Windows).
 *
 * Node 20's `node --test` does not expand glob patterns like `src/**\/*.test.ts`
 * and does not auto-discover `.ts` files when given a directory, so we collect
 * `*.test.ts` paths explicitly and pass them to `tsx --test`.
 */
function findTestFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findTestFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      results.push(fullPath);
    }
  }
  return results;
}

const srcDir = path.resolve(process.cwd(), "src");
const testFiles = findTestFiles(srcDir).sort();

if (testFiles.length === 0) {
  console.info("No *.test.ts files found under src/.");
  process.exit(0);
}

const tsxCli = path.resolve(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
const result = spawnSync(
  process.execPath,
  [tsxCli, "--test", ...process.argv.slice(2), ...testFiles],
  { stdio: "inherit" },
);

process.exit(result.status ?? 1);
