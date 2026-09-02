import type { Job } from "./normalize.ts";
import { makeHash, classifyRole, isRemote } from "./normalize.ts";

// Public, no API key. Used by a lot of larger/international employers.
// https://developers.smartrecruiters.com/docs/posting-api
export async function fetchSmartRecruiters(company: string, slug: string): Promise<Job[]> {
  const url = `https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`SmartRecruiters ${slug}: HTTP ${res.status}`);
  const data = (await res.json()) as { content?: any[] };

  return (data.content ?? []).map((j) => {
    const city = j.location?.city ?? "";
    const region = j.location?.region ?? "";
    const country = j.location?.country ?? "";
    const location = [city, region, country].filter(Boolean).join(", ") || null;

    return {
      hash: makeHash(company, j.name, location),
      company,
      title: j.name,
      location,
      remote: j.location?.remote === true || isRemote(location),
      url: `https://jobs.smartrecruiters.com/${slug}/${j.id}`,
      ats: "smartrecruiters",
      source: "smartrecruiters",
      description: null, // detail endpoint is per-posting; skipped to stay cheap
      roleType: classifyRole(j.name),
      sponsorship: null,
      postedAt: j.releasedDate ?? null,
    };
  });
}
