import { readFileSync } from "node:fs";
import { join } from "node:path";
import { db, ROOT, run, all, logEvent } from "../db/db.ts";
import { loadProfile } from "../core/profile.ts";

function seedCompanies() {
  const raw = JSON.parse(readFileSync(join(ROOT, "companies.json"), "utf8"));
  let n = 0;
  for (const c of raw.companies ?? []) {
    const res = run(
      `insert into companies (name, ats, slug) values (?, ?, ?)
       on conflict(ats, slug) do nothing`,
      c.name, c.ats, c.slug,
    );
    if (res.changes) n++;
  }
  return n;
}

db(); // applies schema.sql
const added = seedCompanies();
const total = all(`select 1 from companies`).length;
const profile = loadProfile();

logEvent("ingest_run", "database initialised");

console.log(`✔ schema applied`);
console.log(`✔ watchlist: ${added} added, ${total} total`);
console.log(profile ? `✔ profile loaded for ${profile.firstName} ${profile.lastName}` : `! no profile.json yet — copy profile.example.json`);
console.log(`\nNext:  npm run ingest   then   npm start`);
