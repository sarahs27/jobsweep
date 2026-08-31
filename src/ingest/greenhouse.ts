import type { Job } from "./normalize.js";
import { makeHash, classifyRole } from "./normalize.js";

// Public, no API key. Covers a huge slice of startups + mid-size cos.
// Docs: https://developers.greenhouse.io/job-board.html
export async function fetchGreenhouse(company: string, slug: string): Promise<Job[]> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Greenhouse ${slug}: HTTP ${res.status}`);
  const data = (await res.json()) as { jobs?: any[] };

  return (data.jobs ?? []).map((j) => {
    const location: string | null = j.location?.name ?? null;
    return {
      hash: makeHash(company, j.title, location),
      company,
      title: j.title,
      location,
      remote: /remote/i.test(location ?? ""),
      url: j.absolute_url,
      ats: "greenhouse",
      description: j.content ?? null, // HTML-escaped when content=true
      roleType: classifyRole(j.title),
      postedAt: j.updated_at ?? null,
    };
  });
}
