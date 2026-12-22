// Apply database migrations as part of a build — except a Vercel preview
// (same rule as Scanvio). Previews would share the production database, so a
// migration on an unmerged branch would reach production before review.
import { execSync } from "node:child_process";

if (process.env.VERCEL_ENV === "preview") {
  console.log("[migrate] Vercel preview: migrations skipped (they run on the production deploy).");
} else {
  // Refuse migrations that would break the live code or a rollback (docs/MIGRATIONS.md). A failed
  // check fails the build, so the deployment that's live now stays live and the database is untouched.
  execSync("node scripts/check-migrations.mjs", { stdio: "inherit" });
  execSync("npx --no-install prisma migrate deploy", { stdio: "inherit" });
}
