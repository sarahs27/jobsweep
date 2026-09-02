import type { Job } from "./normalize.ts";
import { makeHash, classifyRole, isRemote } from "./normalize.ts";

/**
 * The SimplifyJobs community lists — by far the highest-signal source for
 * early-career roles, and the only one that needs no company watchlist.
 * These are plain JSON files in a public git repo, so polling them is free
 * and entirely above board.
 */
const FEEDS = [
  {
    source: "simplify-newgrad",
    url: "https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json",
    fallbackRole: "new_grad" as const,
  },
  {
    source: "simplify-intern",
    url: "https://raw.githubusercontent.com/SimplifyJobs/Summer2026-Internships/dev/.github/scripts/listings.json",
    fallbackRole: "intern" as const,
  },
];

interface SimplifyRow {
  company_name?: string;
  title?: string;
  url?: string;
  locations?: string[];
  active?: boolean;
  is_visible?: boolean;
  date_posted?: number;
  date_updated?: number;
  sponsorship?: string;
  category?: string;
}

function atsFromUrl(url: string): string {
  if (/greenhouse\.io/.test(url)) return "greenhouse";
  if (/lever\.co/.test(url)) return "lever";
  if (/ashbyhq\.com/.test(url)) return "ashby";
  if (/smartrecruiters\.com/.test(url)) return "smartrecruiters";
  if (/myworkdayjobs\.com/.test(url)) return "workday";
  return "other";
}

async function fetchFeed(feed: (typeof FEEDS)[number]): Promise<Job[]> {
  const res = await fetch(feed.url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${feed.source}: HTTP ${res.status}`);
  const rows = (await res.json()) as SimplifyRow[];

  const out: Job[] = [];
  for (const r of rows) {
    // Skip closed / hidden listings — the feed keeps history around.
    if (r.active === false || r.is_visible === false) continue;
    const company = (r.company_name ?? "").trim();
    const title = (r.title ?? "").trim();
    const url = r.url ?? "";
    if (!company || !title || !url) continue;

    const location = (r.locations ?? []).join(" / ") || null;
    const classified = classifyRole(title);

    out.push({
      hash: makeHash(company, title, location),
      company,
      title,
      location,
      remote: isRemote(location),
      url,
      ats: atsFromUrl(url),
      source: feed.source,
      description: null, // the feed carries no body; fetched lazily on open
      // These feeds are curated by cohort, so trust the feed over the title regex.
      roleType: classified === "unknown" ? feed.fallbackRole : classified,
      sponsorship: r.sponsorship ?? null,
      postedAt: r.date_posted ? new Date(r.date_posted * 1000).toISOString() : null,
    });
  }
  return out;
}

export async function fetchSimplify(): Promise<Job[]> {
  const results = await Promise.allSettled(FEEDS.map(fetchFeed));
  const jobs: Job[] = [];
  for (const [i, r] of results.entries()) {
    if (r.status === "fulfilled") jobs.push(...r.value);
    else console.error(`  ! ${FEEDS[i].source}: ${r.reason?.message ?? r.reason}`);
  }
  return jobs;
}
