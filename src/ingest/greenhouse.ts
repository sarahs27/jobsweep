import type { Job } from "./normalize.ts";
import { makeHash, classifyRole, htmlToText, isRemote } from "./normalize.ts";

// Public, no API key. Covers a huge slice of startups + mid-size cos.
// Docs: https://developers.greenhouse.io/job-board.html
export async function fetchGreenhouse(company: string, slug: string): Promise<Job[]> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Greenhouse ${slug}: HTTP ${res.status}`);
  const data = (await res.json()) as { jobs?: any[] };

  return (data.jobs ?? []).map((j) => {
    const location: string | null = j.location?.name ?? null;
    return {
      hash: makeHash(company, j.title, location),
      company,
      title: j.title,
      location,
      remote: isRemote(location),
      url: j.absolute_url,
      ats: "greenhouse",
      source: "greenhouse",
      description: htmlToText(j.content),
      roleType: classifyRole(j.title),
      sponsorship: null,
      postedAt: j.updated_at ?? j.first_published ?? null,
    };
  });
}
