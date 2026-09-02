import { runIngest } from "../ingest/index.ts";

const r = await runIngest({ onLog: (s) => console.log(s) });

if (r.newJobs.length) {
  console.log("\nNew roles:");
  for (const j of r.newJobs) console.log(`  [${String(j.fit).padStart(3)}] ${j.company} — ${j.title}`);
}
if (r.errors.length) {
  console.log("\nErrors:");
  for (const e of r.errors) console.log(`  ! ${e.company}: ${e.message}`);
}
