import "dotenv/config";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { fetchGreenhouse } from "../ingest/greenhouse.js";
import { fetchLever } from "../ingest/lever.js";
import { isRelevant, type Job } from "../ingest/normalize.js";

const { Pool } = pg;

interface Company { name: string; ats: string; slug: string; }

async function loadCompanies(): Promise<Company[]> {
  const raw = await readFile(new URL("../../companies.json", import.meta.url), "utf8");
  return (JSON.parse(raw).companies ?? []) as Company[];
}

async function fetchCompany(c: Company): Promise<Job[]> {
  if (c.ats === "greenhouse") return fetchGreenhouse(c.name, c.slug);
  if (c.ats === "lever") return fetchLever(c.name, c.slug);
  console.warn(`  (skipping unsupported ATS: ${c.ats} for ${c.name})`);
  return [];
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const companies = await loadCompanies();
  let scanned = 0;
  let inserted = 0;

  for (const c of companies) {
    try {
      const jobs = (await fetchCompany(c)).filter((j) => isRelevant(j.title));
      scanned += jobs.length;
      for (const j of jobs) {
        const ins = await pool.query(
          `insert into jobs
             (hash, company, title, location, remote, url, ats, description, role_type, posted_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           on conflict (hash) do nothing
           returning id`,
          [j.hash, j.company, j.title, j.location, j.remote, j.url, j.ats, j.description, j.roleType, j.postedAt],
        );
        if (ins.rowCount) {
          await pool.query(
            `insert into applications (job_id, status) values ($1, 'discovered')`,
            [ins.rows[0].id],
          );
          inserted++;
          console.log(`  + ${j.company} — ${j.title} [${j.roleType}]`);
        }
      }
    } catch (e) {
      console.error(`  ! ${c.name}: ${(e as Error).message}`);
    }
  }

  console.log(`\nDone. ${scanned} relevant roles scanned, ${inserted} new.`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
