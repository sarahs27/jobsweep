import { all, run } from "../db/db.ts";
import type { CompanyRow } from "../ingest/index.ts";

/**
 * Slugs rot — companies switch ATS all the time. This re-checks every entry
 * on the watchlist and disables the dead ones so ingest stays quiet and fast.
 */
const PROBE: Record<string, (s: string) => string> = {
  greenhouse: (s) => `https://boards-api.greenhouse.io/v1/boards/${s}/jobs`,
  lever: (s) => `https://api.lever.co/v0/postings/${s}?mode=json`,
  ashby: (s) => `https://api.ashbyhq.com/posting-api/job-board/${s}`,
  smartrecruiters: (s) => `https://api.smartrecruiters.com/v1/companies/${s}/postings?limit=1`,
};

function count(ats: string, d: any): number {
  if (ats === "lever") return Array.isArray(d) ? d.length : 0;
  if (ats === "smartrecruiters") return d?.totalFound ?? d?.content?.length ?? 0;
  return d?.jobs?.length ?? 0;
}

const companies = all<CompanyRow>(`select * from companies order by name`);
const fix = process.argv.includes("--fix");
let ok = 0;
const dead: CompanyRow[] = [];

let i = 0;
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (i < companies.length) {
      const c = companies[i++];
      const probe = PROBE[c.ats];
      if (!probe) { dead.push(c); continue; }
      try {
        const res = await fetch(probe(c.slug), { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const n = count(c.ats, await res.json());
        if (n === 0) throw new Error("0 postings");
        ok++;
        run(`update companies set last_ok = datetime('now'), last_err = null where id = ?`, c.id);
        console.log(`  ✔ ${c.name} [${c.ats}/${c.slug}] ${n}`);
      } catch (e) {
        dead.push(c);
        run(`update companies set last_err = ? where id = ?`, (e as Error).message, c.id);
        console.log(`  ✘ ${c.name} [${c.ats}/${c.slug}] ${(e as Error).message}`);
      }
    }
  }),
);

console.log(`\n${ok} live, ${dead.length} dead.`);
if (dead.length && fix) {
  for (const c of dead) run(`update companies set enabled = 0 where id = ?`, c.id);
  console.log(`Disabled ${dead.length} dead entries.`);
} else if (dead.length) {
  console.log(`Re-run with --fix to disable them.`);
}
