import { all, get, run, getSettings, setSetting, logEvent } from "../db/db.ts";
import { loadProfile, saveProfile, type Profile } from "./profile.ts";

/**
 * Backup / restore — one JSON file that carries everything a fresh clone can't
 * rebuild for itself.
 *
 * What travels: your profile, your settings, your resume files, and the
 * applications you've actually touched (with just enough of the job attached
 * that the tracker still makes sense on the other machine).
 *
 * What doesn't: the 3,000 discovered jobs and the event log. Those are derived
 * from public APIs and a sweep rebuilds them in about two minutes, so shipping
 * them would only make the file large and stale.
 */

const FORMAT = 1;

/** Statuses that mean "I did something with this" — the rest is just noise. */
const TRACKED = `('tailored','ready_to_apply','applied','confirmed','oa','interview','offer','rejected','ghosted')`;

export interface Backup {
  format: number;
  createdAt: string;
  profile: Profile | null;
  settings: Record<string, string>;
  resumes: {
    label: string; filename: string; mime: string;
    is_default: number; data: string; parsed: string | null; text: string | null;
  }[];
  applications: {
    job: { hash: string; company: string; title: string; location: string | null;
           remote: number; url: string; ats: string | null; source: string | null;
           role_type: string | null; fit_score: number; fit_reasons: string | null;
           posted_at: string | null };
    status: string; starred: number; notes: string | null;
    resume_json: string | null; cover_letter: string | null;
    applied_at: string | null; updated_at: string;
  }[];
}

export function exportAll(): Backup {
  const resumes = all<any>(
    `select label, filename, mime, is_default, bytes, parsed, text from resumes`,
  ).map((r) => ({
    label: r.label, filename: r.filename, mime: r.mime, is_default: r.is_default,
    parsed: r.parsed ?? null, text: r.text ?? null,
    data: Buffer.from(r.bytes).toString("base64"),
  }));

  const applications = all<any>(
    `select j.hash, j.company, j.title, j.location, j.remote, j.url, j.ats, j.source,
            j.role_type, j.fit_score, j.fit_reasons, j.posted_at,
            a.status, a.starred, a.notes, a.resume_json, a.cover_letter,
            a.applied_at, a.updated_at
       from applications a join jobs j on j.id = a.job_id
      where a.status in ${TRACKED} or a.starred = 1
      order by a.updated_at desc`,
  ).map((r) => ({
    job: {
      hash: r.hash, company: r.company, title: r.title, location: r.location,
      remote: r.remote, url: r.url, ats: r.ats, source: r.source,
      role_type: r.role_type, fit_score: r.fit_score, fit_reasons: r.fit_reasons,
      posted_at: r.posted_at,
    },
    status: r.status, starred: r.starred, notes: r.notes,
    resume_json: r.resume_json, cover_letter: r.cover_letter,
    applied_at: r.applied_at, updated_at: r.updated_at,
  }));

  return {
    format: FORMAT,
    createdAt: new Date().toISOString(),
    profile: loadProfile(),
    settings: getSettings(),
    resumes,
    applications,
  };
}

export interface RestoreReport {
  profile: boolean; settings: number; resumes: number;
  applications: number; skipped: number;
}

/**
 * Merge a backup into this database. Idempotent: restoring the same file twice
 * changes nothing the second time, so it's safe to re-run if you're not sure it
 * took. Jobs are matched on their content hash, which is stable across machines.
 */
export function importAll(b: any): RestoreReport {
  if (!b || typeof b !== "object") throw new Error("that isn't a backup file");
  if (b.format !== FORMAT) {
    throw new Error(`backup format ${b.format} — this build reads format ${FORMAT}`);
  }
  const report: RestoreReport = { profile: false, settings: 0, resumes: 0, applications: 0, skipped: 0 };

  if (b.profile) { saveProfile(b.profile as Profile); report.profile = true; }

  // supportedAts and the last-run stamps are derived, not settings you chose.
  for (const [k, v] of Object.entries(b.settings ?? {})) {
    if (k === "supportedAts" || k.startsWith("lastRun")) continue;
    setSetting(k, String(v));
    report.settings++;
  }

  for (const r of b.resumes ?? []) {
    run(
      `insert into resumes (label, filename, mime, bytes, text, parsed, is_default)
       values (?, ?, ?, ?, ?, ?, ?)
       on conflict(label) do update set
         filename = excluded.filename, mime = excluded.mime, bytes = excluded.bytes,
         text = excluded.text, parsed = excluded.parsed, is_default = excluded.is_default`,
      r.label, r.filename, r.mime, Buffer.from(r.data, "base64"),
      r.text ?? null, r.parsed ?? null, r.is_default ? 1 : 0,
    );
    report.resumes++;
  }

  for (const a of b.applications ?? []) {
    const j = a.job;
    if (!j?.hash) { report.skipped++; continue; }
    run(
      `insert into jobs (hash, company, title, location, remote, url, ats, source,
                         role_type, fit_score, fit_reasons, posted_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(hash) do nothing`,
      j.hash, j.company, j.title, j.location, j.remote ? 1 : 0, j.url, j.ats, j.source,
      j.role_type, j.fit_score, j.fit_reasons, j.posted_at,
    );
    const row = get<{ id: number }>(`select id from jobs where hash = ?`, j.hash);
    if (!row) { report.skipped++; continue; }

    // The newer edit wins, so restoring an older backup can't undo work you've
    // already done on this machine.
    run(
      `insert into applications (job_id, status, starred, notes, resume_json,
                                 cover_letter, applied_at, updated_at)
       values (?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(job_id) do update set
         status       = case when excluded.updated_at > applications.updated_at
                             then excluded.status else applications.status end,
         starred      = max(applications.starred, excluded.starred),
         notes        = coalesce(excluded.notes, applications.notes),
         resume_json  = coalesce(applications.resume_json, excluded.resume_json),
         cover_letter = coalesce(applications.cover_letter, excluded.cover_letter),
         applied_at   = coalesce(applications.applied_at, excluded.applied_at),
         updated_at   = max(applications.updated_at, excluded.updated_at)`,
      row.id, a.status, a.starred ? 1 : 0, a.notes, a.resume_json,
      a.cover_letter, a.applied_at, a.updated_at,
    );
    report.applications++;
  }

  logEvent("ingest_run", `restored backup: ${report.applications} applications, ${report.resumes} resumes`);
  return report;
}
