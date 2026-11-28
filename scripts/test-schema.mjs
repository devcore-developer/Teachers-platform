/**
 * Test-schema transform for the SQLite integration harness.
 *
 * The production schema targets PostgreSQL on Neon (provider "postgresql"
 * + directUrl). The integration suites run against throwaway SQLite
 * files, and Prisma rejects `file:` URLs under the postgres provider —
 * so before `db push` + `generate` the suites call this script to derive
 * `prisma/schema.test.prisma`: same models verbatim, provider swapped to
 * "sqlite", directUrl dropped (SQLite has no pooled/direct split).
 *
 * The schema was designed database-agnostic from day one (no native
 * enums, JSON payloads in text columns, cuid() string keys) — this file
 * swap is the ONLY thing the tests need; no model ever changes.
 *
 * Usage: bun scripts/test-schema.mjs   (idempotent, safe to re-run)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const source = readFileSync(join(root, "prisma", "schema.prisma"), "utf8");

const transformed = source.replace(
  /datasource db \{[^}]*\}/,
  `datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}`
);

if (transformed.includes('provider  = "postgresql"') || transformed.includes("directUrl")) {
  console.error("test-schema transform failed — datasource block did not match");
  process.exit(1);
}

writeFileSync(join(root, "prisma", "schema.test.prisma"), transformed);
console.log("prisma/schema.test.prisma written (sqlite provider)");