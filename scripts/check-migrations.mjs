// Migration safety check. Runs in CI and before every production migration (migrate-on-deploy.mjs).
//
// Vercel's Instant Rollback puts back old code, but never the old database. So a migration must
// keep working with the code that's live before it ("expand, then contract"; see docs/MIGRATIONS.md).
// This check refuses statements that break the old code or lose data, in migrations newer than
// BASELINE (everything before it was already applied in production):
//
//   DROP TABLE / DROP COLUMN / DROP TYPE / DROP SCHEMA, TRUNCATE, DELETE FROM,
//   RENAME (tables, columns, enum values), ALTER COLUMN ... TYPE, SET NOT NULL.
//
// When one of these is intended (the "contract" step, after the code that used the old shape is
// gone and no rollback to it is wanted), put this line in that migration.sql, with a reason:
//
//   -- migration-safety: reviewed <why it's safe>
//
// Usage: node scripts/check-migrations.mjs [migrations directory]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** The last migration applied in production when this check was added. Older ones aren't checked. */
export const BASELINE = "20261210151752_firm_security";

export const RULES = [
  { name: "drops a table", re: /\bDROP\s+TABLE\b/i },
  { name: "drops a column", re: /\bDROP\s+COLUMN\b/i },
  { name: "drops a type", re: /\bDROP\s+TYPE\b/i },
  { name: "drops a schema", re: /\bDROP\s+SCHEMA\b/i },
  { name: "empties a table (TRUNCATE)", re: /\bTRUNCATE\b/i },
  { name: "deletes rows (DELETE FROM)", re: /\bDELETE\s+FROM\b/i },
  { name: "renames something (old code still uses the old name)", re: /\bRENAME\b/i },
  { name: "changes a column's type", re: /\bALTER\s+COLUMN\s+"?[\w]+"?\s+(SET\s+DATA\s+)?TYPE\b/i },
  { name: "makes a column required (old code may still write NULL)", re: /\bSET\s+NOT\s+NULL\b/i },
];

const REVIEWED = /^[ \t]*--[ \t]*migration-safety:[ \t]*reviewed[ \t]+\S/im;

/** Strip -- comments and quoted strings so words inside them don't count. */
function code(sql) {
  return sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");
}

/** Problems in one migration's SQL: [] when it's safe or marked as reviewed. */
export function problemsIn(sql) {
  if (REVIEWED.test(sql)) return [];
  const body = code(sql);
  return RULES.filter((r) => r.re.test(body)).map((r) => r.name);
}

export function checkMigrations(dir) {
  const found = [];
  for (const name of readdirSync(dir).sort()) {
    if (name <= BASELINE) continue;
    const file = join(dir, name, "migration.sql");
    try {
      if (!statSync(file).isFile()) continue;
    } catch {
      continue;
    }
    const problems = problemsIn(readFileSync(file, "utf8"));
    if (problems.length) found.push({ name, problems });
  }
  return found;
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const dir = process.argv[2] ?? "prisma/migrations";
  const found = checkMigrations(dir);
  if (found.length === 0) {
    console.log("[migrations] Safety check passed.");
  } else {
    console.error("[migrations] These migrations could break the live site or a rollback:");
    for (const f of found) console.error(`  ${f.name}: ${f.problems.join("; ")}`);
    console.error("See docs/MIGRATIONS.md. If it's intended, add '-- migration-safety: reviewed <reason>' to that migration.sql.");
    process.exit(1);
  }
}
