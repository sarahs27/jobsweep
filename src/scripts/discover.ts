import { run, all } from "../db/db.ts";

/**
 * Auto-grow the watchlist. The SimplifyJobs feeds link straight to real ATS
 * application URLs, so the slugs are extractable and guaranteed valid — much
 * better than guessing company slugs by hand.
 */
const FEEDS = [
  "https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json",
  "https://raw.githubusercontent.com/SimplifyJobs/Summer2026-Internships/dev/.github/scripts/listings.json",
];

const PATTERNS: [RegExp, string][] = [
  [/job-boards\.greenhouse\.io\/([^/?#]+)/, "greenhouse"],
  [/boards\.greenhouse\.io\/([^/?#]+)/, "greenhouse"],
  [/jobs\.lever\.co\/([^/?#]+)/, "lever"],
  [/jobs\.ashbyhq\.com\/([^/?#]+)/, "ashby"],
  [/jobs\.smartrecruiters\.com\/([^/?#]+)/, "smartrecruiters"],
];

const minCount = Number(process.argv.find((a) => a.startsWith("--min="))?.split("=")[1] ?? 2);
const found = new Map<string, { name: string; ats: string; slug: string; n: number }>();

for (const url of FEEDS) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const r of (await res.json()) as any[]) {
      if (r.active === false || !r.url || !r.company_name) continue;
      for (const [re, ats] of PATTERNS) {
        const m = r.url.match(re);
        if (!m) continue;
        const slug = m[1];
        if (!slug || slug === "embed") break;
        const key = `${ats}/${slug}`;
        if (!found.has(key)) found.set(key, { name: r.company_name, ats, slug, n: 0 });
        found.get(key)!.n++;
        break;
      }
    }
  } catch (e) {
    console.error(`! ${url}: ${(e as Error).message}`);
  }
}

const before = all(`select 1 from companies`).length;
let added = 0;
for (const c of found.values()) {
  if (c.n < minCount) continue;
  const res = run(
    `insert into companies (name, ats, slug) values (?, ?, ?)
     on conflict(ats, slug) do nothing`,
    c.name, c.ats, c.slug,
  );
  if (res.changes) { added++; console.log(`  + ${c.name} [${c.ats}/${c.slug}] ${c.n} postings`); }
}

console.log(`\nDiscovered ${found.size} boards; added ${added} new (min ${minCount} postings).`);
console.log(`Watchlist: ${before} → ${before + added}. Run \`npm run verify -- --fix\` to prune dead ones.`);
