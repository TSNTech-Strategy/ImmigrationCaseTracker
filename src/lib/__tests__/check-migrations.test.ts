import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BASELINE, checkMigrations, problemsIn } from "../../../scripts/check-migrations.mjs";

describe("migration safety check", () => {
  it("passes additive changes", () => {
    expect(problemsIn('CREATE TABLE "X" ("id" TEXT);\nALTER TABLE "Y" ADD COLUMN "z" TEXT;\nCREATE INDEX "i" ON "Y"("z");')).toEqual([]);
  });
  it("flags changes that break the live code or a rollback", () => {
    expect(problemsIn('ALTER TABLE "Y" DROP COLUMN "z";')).toEqual(["drops a column"]);
    expect(problemsIn('ALTER TABLE "Y" RENAME COLUMN "a" TO "b";')).toHaveLength(1);
    expect(problemsIn('ALTER TABLE "Y" ALTER COLUMN "a" SET DATA TYPE INTEGER;')).toEqual(["changes a column's type"]);
    expect(problemsIn('ALTER TABLE "Y" ALTER COLUMN "a" SET NOT NULL;')).toHaveLength(1);
    expect(problemsIn('DROP TABLE "Y";')).toEqual(["drops a table"]);
  });
  it("ignores comments and strings, and accepts a reviewed migration with a reason", () => {
    expect(problemsIn("-- we used to DROP TABLE here\nINSERT INTO t VALUES ('DROP TABLE');")).toEqual([]);
    expect(problemsIn('-- migration-safety: reviewed\nDROP TABLE "Y";')).toEqual(["drops a table"]);
    expect(problemsIn('-- migration-safety: reviewed old table unused since the March release\nDROP TABLE "Y";')).toEqual([]);
  });
  it("checks only migrations after the baseline", () => {
    const dir = mkdtempSync(join(tmpdir(), "migrations-"));
    const add = (name: string, sql: string) => {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "migration.sql"), sql);
    };
    add("20200101000000_old", 'ALTER TABLE "Y" DROP COLUMN "z";');
    add(BASELINE, 'ALTER TABLE "Y" DROP COLUMN "z";');
    add("20991231000000_new", 'DROP TABLE "Y";');
    expect(checkMigrations(dir)).toEqual([{ name: "20991231000000_new", problems: ["drops a table"] }]);
  });
  it("passes the repository's own migrations", () => {
    expect(checkMigrations("prisma/migrations")).toEqual([]);
  });
});
