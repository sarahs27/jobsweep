import type { Job } from "./normalize.ts";
import { makeHash, classifyRole, isRemote } from "./normalize.ts";

// Public, no API key. Heavy coverage of AI/infra startups.
// https://developers.ashbyhq.com/docs/public-job-posting-api
export async function fetchAshby(company: string, slug: string): Promise<Job[]> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Ashby ${slug}: HTTP ${res.status}`);
  const data = (await res.json()) as { jobs?: any[] };

  return (data.jobs ?? []).map((j) => {
    const title = String(j.title ?? "").trim();
    const secondary = (j.secondaryLocations ?? [])
      .map((s: any) => s?.location)
      .filter(Boolean);
    const location: string | null = j.location ?? secondary[0] ?? null;
    const allLocs = [location, ...secondary].filter(Boolean).join(" / ");

    return {
      hash: makeHash(company, title, location),
      company,
      title,
      location: allLocs || null,
      remote: j.isRemote === true || isRemote(allLocs),
      url: j.jobUrl ?? j.applyUrl,
      ats: "ashby",
      source: "ashby",
      description: j.descriptionPlain ?? null,
      roleType: classifyRole(title),
      sponsorship: null,
      postedAt: j.publishedAt ?? null,
    };
  });
}
