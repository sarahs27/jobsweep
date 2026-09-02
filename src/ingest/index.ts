import { all, run, get, logEvent, num } from "../db/db.ts";
import { loadProfile } from "../core/profile.ts";
import { scoreJob } from "../core/score.ts";
import { isRelevant, type Job } from "./normalize.ts";
import { fetchGreenhouse } from "./greenhouse.ts";
import { fetchLever } from "./lever.ts";
import { fetchAshby } from "./ashby.ts";
import { fetchSmartRecruiters } from "./smartrecruiters.ts";
import { fetchSimplify } from "./simplify.ts";

export interface CompanyRow {
  id: number; name: string; ats: string; slug: string; enabled: number;
}

const FETCHERS: Record<string, (name: string, slug: string) => Promise<Job[]>> = {
  greenhouse: fetchGreenhouse,
  lever: fetchLever,
  ashby: fetchAshby,
  smartrecruiters: fetchSmartRecruiters,
};

export const SUPPORTED_ATS = Object.keys(FETCHERS);

export interface IngestResult {
  scanned: number;
  inserted: number;
  updated: number;
  errors: { company: string; message: string }[];
  newJobs: { company: string; title: string; fit: number }[];
  ranAt: string;
}

/** Bounded-concurrency map — keeps us polite to every API we touch. */
async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

function upsert(job: Job, profile: ReturnType<typeof loadProfile>): "new" | "same" | "skip" {
  const fit = profile ? scoreJob(job, profile) : { score: 50, reasons: ["no profile loaded"], blocked: false };

  // Blocked jobs are dropped at the door rather than stored and hidden.
  if (fit.blocked) return "skip";
  if (fit.score < num("minFitScore")) return "skip";

  const existing = get<{ id: number }>(`select id from jobs where hash = ?`, job.hash);
  if (existing) {
    run(
      `update jobs set fit_score = ?, fit_reasons = ?, url = ?, description = coalesce(?, description)
       where id = ?`,
      fit.score, JSON.stringify(fit.reasons), job.url, job.description, existing.id,
    );
    return "same";
  }

  const res = run(
    `insert into jobs
       (hash, company, title, location, remote, url, ats, source, description,
        role_type, sponsorship, fit_score, fit_reasons, posted_at)
     values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    job.hash, job.company, job.title, job.location, job.remote ? 1 : 0, job.url,
    job.ats, job.source, job.description, job.roleType, job.sponsorship,
    fit.score, JSON.stringify(fit.reasons), job.postedAt,
  );
  const jobId = Number(res.lastInsertRowid);
  run(`insert into applications (job_id, status) values (?, 'discovered')`, jobId);
  logEvent("discovered", `${job.company} — ${job.title} (fit ${fit.score})`, jobId);
  return "new";
}

export async function runIngest(opts: { onLog?: (s: string) => void } = {}): Promise<IngestResult> {
  const log = opts.onLog ?? (() => {});
  const profile = loadProfile();
  const companies = all<CompanyRow>(`select * from companies where enabled = 1`);
  const errors: IngestResult["errors"] = [];
  const newJobs: IngestResult["newJobs"] = [];
  let scanned = 0, inserted = 0, updated = 0;

  const batches: Job[][] = [];

  // 1. Community feeds (no watchlist required, biggest yield).
  try {
    log("fetching SimplifyJobs feeds…");
    const jobs = await fetchSimplify();
    log(`  simplify: ${jobs.length} listings`);
    batches.push(jobs);
  } catch (e) {
    errors.push({ company: "simplify", message: (e as Error).message });
  }

  // 2. Per-company ATS boards.
  log(`fetching ${companies.length} company boards…`);
  const perCompany = await pool(companies, 8, async (c) => {
    const fetcher = FETCHERS[c.ats];
    if (!fetcher) {
      errors.push({ company: c.name, message: `unsupported ATS "${c.ats}"` });
      return [] as Job[];
    }
    try {
      // One retry: a single timeout on a big board (Palantir's Lever feed is
      // slow) would otherwise silently zero out that whole source for the run.
      let jobs: Job[];
      try {
        jobs = await fetcher(c.name, c.slug);
      } catch (first) {
        await new Promise((r) => setTimeout(r, 1_500));
        jobs = await fetcher(c.name, c.slug);
      }
      run(`update companies set last_ok = datetime('now'), last_err = null where id = ?`, c.id);
      return jobs;
    } catch (e) {
      const message = (e as Error).message;
      errors.push({ company: c.name, message });
      run(`update companies set last_err = ? where id = ?`, message, c.id);
      return [] as Job[];
    }
  });
  batches.push(...perCompany);

  // 3. Filter, score, store.
  const seen = new Set<string>();
  for (const batch of batches) {
    for (const job of batch) {
      if (!isRelevant(job.title)) continue;
      if (seen.has(job.hash)) continue; // same role from two sources in one run
      seen.add(job.hash);
      scanned++;
      const r = upsert(job, profile);
      if (r === "new") {
        inserted++;
        const j = get<{ fit_score: number }>(`select fit_score from jobs where hash = ?`, job.hash);
        newJobs.push({ company: job.company, title: job.title, fit: j?.fit_score ?? 0 });
      } else if (r === "same") updated++;
    }
  }

  autoGhost();

  const ranAt = new Date().toISOString();
  setLastRun(ranAt, inserted);
  logEvent("ingest_run", `scanned ${scanned}, ${inserted} new, ${errors.length} errors`);
  log(`done: ${scanned} relevant, ${inserted} new, ${updated} refreshed, ${errors.length} errors`);

  return { scanned, inserted, updated, errors, newJobs: newJobs.slice(0, 50), ranAt };
}

/** Applications with no movement for N days become 'ghosted' automatically. */
function autoGhost() {
  const days = num("ghostAfterDays");
  if (days <= 0) return;
  run(
    `update applications
        set status = 'ghosted', updated_at = datetime('now')
      where status in ('applied','confirmed')
        and julianday('now') - julianday(coalesce(applied_at, updated_at)) > ?`,
    days,
  );
}

function setLastRun(iso: string, inserted: number) {
  run(
    `insert into settings (key, value) values ('lastRunAt', ?)
     on conflict(key) do update set value = excluded.value`, iso);
  run(
    `insert into settings (key, value) values ('lastRunNew', ?)
     on conflict(key) do update set value = excluded.value`, String(inserted));
}
