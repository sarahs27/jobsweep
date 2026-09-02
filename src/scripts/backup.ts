/**
 * Backup from the terminal, for when the browser isn't the convenient place.
 *
 *   npm run backup                        → jobsweep-backup-YYYY-MM-DD.json
 *   npm run backup -- out.json
 *   npm run backup -- --restore in.json
 */
import { writeFileSync, readFileSync } from "node:fs";
import { exportAll, importAll } from "../core/backup.ts";

const args = process.argv.slice(2);
const ri = args.indexOf("--restore");

if (ri !== -1) {
  const file = args[ri + 1];
  if (!file) { console.error("usage: npm run backup -- --restore <file.json>"); process.exit(1); }
  const r = importAll(JSON.parse(readFileSync(file, "utf8")));
  console.log(`✔ restored from ${file}`);
  console.log(`  profile ${r.profile ? "yes" : "no"} · ${r.resumes} resumes · ` +
              `${r.settings} settings · ${r.applications} applications` +
              (r.skipped ? ` · ${r.skipped} skipped` : ""));
  console.log(`\nNext:  npm run ingest   to refill the job feed`);
} else {
  const out = args[0] ?? `jobsweep-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const b = exportAll();
  writeFileSync(out, JSON.stringify(b, null, 2));
  console.log(`✔ wrote ${out}`);
  console.log(`  profile ${b.profile ? "yes" : "no"} · ${b.resumes.length} resumes · ` +
              `${Object.keys(b.settings).length} settings · ${b.applications.length} applications`);
  console.log(`\nKeep this file. It's the only copy of anything you can't re-download.`);
}
