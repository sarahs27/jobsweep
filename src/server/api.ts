import { all, get, run, logEvent, getSettings, setSetting, num } from "../db/db.ts";
import { loadProfile, saveProfile, type Profile } from "../core/profile.ts";
import { runIngest, SUPPORTED_ATS } from "../ingest/index.ts";
import { tailorResume, writeCoverLetter, buildVoiceCard, saveTailoring, TailorUnavailable } from "../core/tailor.ts";
import { htmlToText } from "../ingest/normalize.ts";
import { scoreJob, locationAliases, realPlaces } from "../core/score.ts";
import {
  listResumes, getResumeFile, defaultResume, setDefaultResume, deleteResume,
  saveResume, parseResume, applyParsedToProfile,
} from "../core/resume.ts";
import { exportAll, importAll } from "../core/backup.ts";

export const STATUSES = [
  "discovered", "queued", "tailored", "ready_to_apply", "applied",
  "confirmed", "oa", "interview", "offer", "rejected", "ghosted", "archived",
] as const;

const ACTIVE = `('applied','confirmed','oa','interview','offer')`;

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let ingestInFlight: Promise<any> | null = null;

/** Only one ingest at a time — the UI button and the scheduler share this. */
export function ingestOnce() {
  if (!ingestInFlight) {
    ingestInFlight = runIngest().finally(() => { ingestInFlight = null; });
  }
  return ingestInFlight;
}

export const isIngesting = () => ingestInFlight !== null;

// ---------------------------------------------------------------------------

function jobRow(r: any) {
  return {
    ...r,
    remote: !!r.remote,
    starred: !!r.starred,
    fit_reasons: r.fit_reasons ? JSON.parse(r.fit_reasons) : [],
  };
}

export function listJobs(q: URLSearchParams) {
  const where: string[] = [];
  const params: any[] = [];

  const status = q.get("status");
  if (status && status !== "all") {
    if (status === "active") where.push(`a.status in ${ACTIVE}`);
    else if (status === "inbox") where.push(`a.status in ('discovered','queued')`);
    // Everything the tracker cares about: anything you've actually touched.
    else if (status === "tracked") where.push(`a.status not in ('discovered','queued','archived')`);
    else { where.push(`a.status = ?`); params.push(status); }
  }
  const search = q.get("q")?.trim();
  if (search) {
    where.push(`(j.title like ? or j.company like ? or j.location like ?)`);
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  const role = q.get("role");
  if (role && role !== "all") { where.push(`j.role_type = ?`); params.push(role); }
  const src = q.get("source");
  if (src && src !== "all") { where.push(`j.source = ?`); params.push(src); }
  if (q.get("starred") === "1") where.push(`a.starred = 1`);
  if (q.get("remote") === "1") where.push(`j.remote = 1`);

  // Location. Comma-separated, matched against every city on the posting, so a
  // role listed in both NYC and SF shows up under "New York" — you only lose the
  // ones that are SF-and-nowhere-else. Aliases mean "NYC" finds "New York, NY".
  const locQ = q.get("loc")?.trim();
  if (locQ) {
    const wants = locQ.split(",").map((s) => s.trim()).filter(Boolean).flatMap(locationAliases);
    if (wants.length) {
      // glob, not like: the short aliases need word boundaries or "LA" matches
      // Atlanta and Dallas. Padding with spaces lets the boundary class hit the
      // start and end of the string too.
      const ors = wants.map(() => `' ' || lower(j.location) || ' ' glob ?`);
      params.push(...wants.map((w) => `*[^a-z0-9]${w.toLowerCase()}[^a-z0-9]*`));
      // "Remote" as a location should also catch rows flagged remote by the feed.
      if (/remote|anywhere/i.test(locQ)) ors.push(`j.remote = 1`);
      where.push(`(${ors.join(" or ")})`);
    }
  }

  // Age. Boards report when the req first opened, and some sit open for years —
  // without this the feed is full of 2020 postings nobody is still reading.
  const maxAge = Number(q.get("maxAge") ?? 0);
  if (maxAge > 0) {
    where.push(`julianday('now') - julianday(coalesce(j.posted_at, j.discovered_at)) <= ?`);
    params.push(maxAge);
  }

  const minFit = Number(q.get("minFit") ?? 0);
  if (minFit > 0) { where.push(`j.fit_score >= ?`); params.push(minFit); }

  const sortKey = q.get("sort") ?? "fit";
  const sort = sortKey === "new" ? `j.discovered_at desc`
    : sortKey === "posted" ? `coalesce(j.posted_at, j.discovered_at) desc`
    : sortKey === "company" ? `j.company asc`
    : `j.fit_score desc, j.discovered_at desc`;

  const limit = Math.min(500, Number(q.get("limit") ?? 200));

  const clause = where.length ? "where " + where.join(" and ") : "";

  // Deliberately NOT `j.*`: full descriptions turn a 60-row page into ~400 KB.
  // The list gets a snippet; the detail pane fetches the body from /api/jobs/:id.
  const sql = `
    select j.id, j.company, j.title, j.location, j.remote, j.url, j.ats, j.source,
           j.role_type, j.sponsorship, j.fit_score, j.fit_reasons,
           j.posted_at, j.discovered_at,
           substr(j.description, 1, 220) as snippet,
           (j.description is not null) as has_description,
           a.status, a.starred, a.notes, a.applied_at,
           (a.cover_letter is not null) as has_cover,
           (a.resume_json  is not null) as has_resume
      from jobs j join applications a on a.job_id = j.id
     ${clause}
     order by ${sort} limit ?`;

  const rows = all(sql, ...params, limit).map(jobRow);
  const total = get<{ n: number }>(
    `select count(*) as n from jobs j join applications a on a.job_id = j.id ${clause}`,
    ...params,
  )?.n ?? rows.length;

  return { jobs: rows, total, shown: rows.length, truncated: total > rows.length };
}

export function getJob(id: number) {
  const r = get(
    `select j.*, a.status, a.starred, a.notes, a.resume_json, a.cover_letter, a.applied_at
       from jobs j join applications a on a.job_id = j.id where j.id = ?`, id);
  if (!r) throw new HttpError(404, "job not found");
  const out: any = jobRow(r);
  out.resume_json = r.resume_json ? JSON.parse(r.resume_json) : null;
  return out;
}

export function stats() {
  const byStatus = Object.fromEntries(
    all<{ status: string; n: number }>(
      `select status, count(*) n from applications group by status`).map((r) => [r.status, r.n]),
  );
  const total = all(`select 1 from jobs`).length;
  const applied = all<{ n: number }>(
    `select count(*) n from applications where status in ${ACTIVE}`)[0]?.n ?? 0;
  const interviews = (byStatus.interview ?? 0) + (byStatus.offer ?? 0);
  const responded = interviews + (byStatus.oa ?? 0) + (byStatus.rejected ?? 0);

  return {
    total,
    applied,
    byStatus,
    interviews,
    responseRate: applied ? Math.round((responded / applied) * 100) : 0,
    bySource: all(`select source, count(*) n from jobs group by source order by n desc`),
    topCompanies: all(
      `select company, count(*) n, max(fit_score) best from jobs
        group by company order by n desc limit 10`),
    fitBuckets: all(`
      select case when fit_score >= 80 then '80+'
                  when fit_score >= 60 then '60-79'
                  when fit_score >= 40 then '40-59'
                  else '<40' end bucket,
             count(*) n
        from jobs group by bucket`),
    lastRunAt: getSettings().lastRunAt ?? null,
    lastRunNew: Number(getSettings().lastRunNew ?? 0),
    ingesting: isIngesting(),
  };
}

export function feed(limit = 40) {
  return all(
    `select e.*, j.company, j.title from events e
     left join jobs j on j.id = e.job_id
     order by e.id desc limit ?`, limit);
}

export function setStatus(jobId: number, status: string) {
  if (!STATUSES.includes(status as any)) throw new HttpError(400, `unknown status "${status}"`);
  const prev = get<{ status: string }>(`select status from applications where job_id = ?`, jobId);
  if (!prev) throw new HttpError(404, "application not found");
  run(
    `update applications
        set status = ?, updated_at = datetime('now'),
            applied_at = case when ? = 'applied' and applied_at is null
                              then datetime('now') else applied_at end
      where job_id = ?`, status, status, jobId);
  logEvent("status_change", `${prev.status} → ${status}`, jobId);
  return getJob(jobId);
}

export function setStarred(jobId: number, starred: boolean) {
  run(`update applications set starred = ?, updated_at = datetime('now') where job_id = ?`,
      starred ? 1 : 0, jobId);
  return getJob(jobId);
}

export function setNotes(jobId: number, notes: string) {
  run(`update applications set notes = ?, updated_at = datetime('now') where job_id = ?`, notes, jobId);
  return getJob(jobId);
}

/**
 * Application forms need plain text, and the feed-sourced jobs have no body.
 * Fetch the description lazily the first time a job is opened.
 */
export async function hydrate(jobId: number) {
  const job = getJob(jobId);
  if (job.description) return job;

  const fetchers: Record<string, () => Promise<string | null>> = {
    greenhouse: async () => {
      const m = job.url.match(/greenhouse\.io\/([^/]+)\/jobs\/(\d+)/);
      if (!m) return null;
      const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}`,
        { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) return null;
      return htmlToText((await r.json() as any).content);
    },
    lever: async () => {
      const m = job.url.match(/lever\.co\/([^/]+)\/([a-f0-9-]+)/i);
      if (!m) return null;
      const r = await fetch(`https://api.lever.co/v0/postings/${m[1]}/${m[2]}?mode=json`,
        { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) return null;
      return (await r.json() as any).descriptionPlain ?? null;
    },
  };

  try {
    const text = await fetchers[job.ats]?.();
    if (text) {
      run(`update jobs set description = ? where id = ?`, text, jobId);
      return getJob(jobId);
    }
  } catch { /* description is a nice-to-have; never block the UI on it */ }
  return job;
}

// --- AI actions -------------------------------------------------------------

function requireProfile(): Profile {
  const p = loadProfile();
  if (!p) throw new HttpError(400, "No profile yet — fill in Profile first.");
  return p;
}

export async function doTailor(jobId: number, what: "resume" | "cover" | "both", extra?: string) {
  const p = requireProfile();
  const job = await hydrate(jobId);
  try {
    const resume = what !== "cover" ? await tailorResume(p, job) : null;
    const cover = what !== "resume" ? await writeCoverLetter(p, job, extra) : null;
    saveTailoring(jobId, resume, cover);
    return { resume, cover, job: getJob(jobId) };
  } catch (e) {
    if (e instanceof TailorUnavailable) throw new HttpError(503, e.message);
    throw new HttpError(500, (e as Error).message);
  }
}

export async function doVoiceCard() {
  const p = requireProfile();
  try {
    const card = await buildVoiceCard(p);
    saveProfile({ ...p, voiceCard: card });
    return { voiceCard: card };
  } catch (e) {
    if (e instanceof TailorUnavailable) throw new HttpError(503, e.message);
    throw new HttpError(500, (e as Error).message);
  }
}

/**
 * Everything needed to fill an application form, in one payload.
 * The UI turns this into copy-to-clipboard fields; a browser extension
 * could consume the same shape.
 */
export function autofillPayload(jobId: number) {
  const p = requireProfile();
  const job = getJob(jobId);
  return {
    job: { company: job.company, title: job.title, url: job.url },
    fields: {
      first_name: p.firstName,
      last_name: p.lastName,
      full_name: `${p.firstName} ${p.lastName}`,
      email: p.email,
      phone: p.phone,
      location: p.location,
      linkedin: p.linkedin ?? "",
      github: p.github ?? "",
      website: p.portfolio ?? "",
      school: p.school,
      degree: p.degree,
      graduation: p.gradMonth,
      gpa: p.gpa ?? "",
      work_authorized: p.workAuthorized ? "Yes" : "No",
      requires_sponsorship: p.needsSponsorship ? "Yes" : "No",
      cover_letter: job.cover_letter ?? "",
    },
    resume: job.resume_json,
  };
}

// --- browser extension ------------------------------------------------------
// The extension is the thing that actually fills the form. It needs to know
// which job a tab is, and it needs the resume bytes to attach.

/** Match a browser tab to a job in the feed. ATS URLs carry a stable id. */
export function matchByUrl(rawUrl: string) {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return null; }

  // Exact first, then host+path (query strings differ between the board link
  // and the application page), then the ATS job id anywhere in the URL.
  const exact = get<any>(
    `select j.*, a.status from jobs j join applications a on a.job_id = j.id
      where j.url = ?`, rawUrl);
  if (exact) return jobRow(exact);

  const stem = `${u.origin}${u.pathname}`.replace(/\/(apply|application)\/?$/, "");
  const byStem = get<any>(
    `select j.*, a.status from jobs j join applications a on a.job_id = j.id
      where j.url like ? limit 1`, `${stem}%`);
  if (byStem) return jobRow(byStem);

  const id = rawUrl.match(/(?:gh_jid=|\/jobs?\/|\/postings?\/[^/]+\/)([0-9a-f-]{6,})/i)?.[1];
  if (id) {
    const byId = get<any>(
      `select j.*, a.status from jobs j join applications a on a.job_id = j.id
        where j.url like ? limit 1`, `%${id}%`);
    if (byId) return jobRow(byId);
  }
  return null;
}

export function extensionMatch(rawUrl: string) {
  const job = matchByUrl(rawUrl);
  return {
    job: job && {
      id: job.id, company: job.company, title: job.title,
      fit_score: job.fit_score, status: job.status,
    },
    variants: listResumes().map((r) => ({ id: String(r.id), label: r.label })),
  };
}

/**
 * Everything the content script needs in one payload: profile fields, the
 * tailored cover letter if this job has one, and the resume as a data URL so
 * it can be turned back into a real File and attached to the form's upload.
 */
export function extensionPayload(rawUrl: string, variantId?: string) {
  const p = requireProfile();
  const job = matchByUrl(rawUrl);

  const chosen = variantId ? Number(variantId) : defaultResume()?.id;
  const file = chosen ? getResumeFile(chosen) : undefined;

  return {
    job: job && { id: job.id, company: job.company, title: job.title },
    fields: {
      first_name: p.firstName,
      last_name: p.lastName,
      full_name: `${p.firstName} ${p.lastName}`,
      email: p.email,
      phone: p.phone,
      location: p.location,
      state: p.state ?? "",
      zip: p.zip ?? "",
      country: p.country ?? "United States",
      linkedin: p.linkedin ?? "",
      github: p.github ?? "",
      website: p.portfolio ?? "",
      school: p.school,
      degree: p.degree,
      discipline: p.discipline ?? "Computer Science",
      graduation: p.gradMonth,
      gpa: p.gpa ?? "",
      pronouns: p.pronouns ?? "",
      how_heard: p.howHeard ?? "",
      work_authorized: p.workAuthorized ? "Yes" : "No",
      requires_sponsorship: p.needsSponsorship ? "Yes" : "No",
      cover_letter: job?.cover_letter ?? "",
    },
    resume: file && {
      filename: file.filename,
      dataUrl: `data:${file.mime};base64,${Buffer.from(file.bytes).toString("base64")}`,
    },
  };
}

// --- resumes ----------------------------------------------------------------

export function readResumes() {
  return listResumes();
}

export function uploadResume(body: any) {
  const label = String(body?.label ?? "").trim();
  const filename = String(body?.filename ?? "resume.pdf").trim();
  const b64 = String(body?.data ?? "");
  if (!label) throw new HttpError(400, "a label is required (e.g. \"With grad school\")");
  if (!b64) throw new HttpError(400, "no file data");

  const bytes = Buffer.from(b64.replace(/^data:[^,]*,/, ""), "base64");
  if (!bytes.length) throw new HttpError(400, "file was empty");
  if (bytes.length > 8_000_000) throw new HttpError(413, "resume larger than 8 MB");

  const mime = /\.pdf$/i.test(filename) ? "application/pdf"
    : /\.txt$/i.test(filename) ? "text/plain"
    : String(body?.mime ?? "application/pdf");

  return saveResume(label, filename, mime, bytes);
}

export function getResumeFileOr404(id: number) {
  const f = getResumeFile(id);
  if (!f) throw new HttpError(404, "resume not found");
  return f;
}

export function makeDefaultResume(id: number) { return setDefaultResume(id); }
export function removeResume(id: number) { return deleteResume(id); }

export async function parseResumeInto(id: number, overwrite: boolean) {
  const parsed = await parseResume(id);
  const profile = applyParsedToProfile(parsed, overwrite);
  return { parsed, profile };
}

// --- backup -----------------------------------------------------------------
//
// data/ and profile.json are gitignored, so cloning the repo on another machine
// gets you the code and none of your stuff. This is how your stuff moves.

export function makeBackup() {
  return exportAll();
}

export function loadBackup(body: any) {
  try {
    return importAll(body);
  } catch (e: any) {
    throw new HttpError(400, e?.message ?? "could not read that backup");
  }
}

// --- settings / profile / companies ----------------------------------------

export function readSettings() {
  return { ...getSettings(), supportedAts: SUPPORTED_ATS };
}

export function writeSettings(patch: Record<string, unknown>) {
  for (const [k, v] of Object.entries(patch)) {
    if (k === "lastRunAt" || k === "lastRunNew") continue;
    setSetting(k, String(v));
  }
  return readSettings();
}

export function readProfile() {
  return loadProfile();
}

export function writeProfile(p: Profile) {
  if (!p || typeof p !== "object") throw new HttpError(400, "invalid profile");
  saveProfile(p);
  return loadProfile();
}

export function listCompanies() {
  return all(`select * from companies order by enabled desc, name`);
}

export function addCompany(c: { name: string; ats: string; slug: string }) {
  if (!c?.name || !c?.slug) throw new HttpError(400, "name and slug required");
  if (!SUPPORTED_ATS.includes(c.ats)) throw new HttpError(400, `ats must be one of ${SUPPORTED_ATS.join(", ")}`);
  run(`insert into companies (name, ats, slug) values (?, ?, ?)
       on conflict(ats, slug) do update set enabled = 1, name = excluded.name`,
      c.name, c.ats, c.slug);
  return listCompanies();
}

export function toggleCompany(id: number, enabled: boolean) {
  run(`update companies set enabled = ? where id = ?`, enabled ? 1 : 0, id);
  return listCompanies();
}

export function deleteCompany(id: number) {
  run(`delete from companies where id = ?`, id);
  return listCompanies();
}

/** Recompute every stored job against the current profile + thresholds. */
export function rescoreAll() {
  const p = requireProfile();
  let changed = 0, dropped = 0;
  for (const j of all(`select * from jobs`)) {
    // The DB is snake_case and scoreJob takes the normalized camelCase shape.
    // postedAt was missing here, so re-scoring silently dropped the whole
    // freshness term and a 2020 req kept whatever score it was ingested with.
    const fit = scoreJob(
      { ...j, roleType: j.role_type, postedAt: j.posted_at, remote: !!j.remote }, p);
    if (fit.blocked || fit.score < num("minFitScore")) {
      const st = get<{ status: string }>(`select status from applications where job_id = ?`, j.id);
      // Never delete something you've already acted on.
      if (st && ["discovered", "queued"].includes(st.status)) {
        run(`delete from jobs where id = ?`, j.id);
        dropped++;
        continue;
      }
    }
    if (fit.score !== j.fit_score) changed++;
    run(`update jobs set fit_score = ?, fit_reasons = ? where id = ?`,
        fit.score, JSON.stringify(fit.reasons), j.id);
  }
  logEvent("ingest_run", `rescored: ${changed} changed, ${dropped} dropped`);
  return { changed, dropped };
}
