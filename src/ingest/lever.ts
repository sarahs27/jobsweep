import type { Job } from "./normalize.ts";
import { makeHash, classifyRole, isRemote } from "./normalize.ts";

// Public, no API key.
// Docs: https://github.com/lever/postings-api
export async function fetchLever(company: string, slug: string): Promise<Job[]> {
  const url = `https://api.lever.co/v0/postings/${slug}?mode=json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Lever ${slug}: HTTP ${res.status}`);
  const data = (await res.json()) as any[];

  return (data ?? []).map((j) => {
    const location: string | null = j.categories?.location ?? null;
    return {
      hash: makeHash(company, j.text, location),
      company,
      title: j.text,
      location,
      remote: /remote/i.test(j.workplaceType ?? "") || isRemote(location),
      url: j.hostedUrl,
      ats: "lever",
      source: "lever",
      description: j.descriptionPlain ?? null,
      roleType: classifyRole(j.text),
      sponsorship: null,
      postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
    };
  });
}
