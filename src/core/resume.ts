import { all, get, run, logEvent } from "../db/db.ts";
import { ask, askWithPdf, TailorUnavailable } from "./tailor.ts";
import { loadProfile, saveProfile, type Profile, type ExperienceBlock } from "./profile.ts";

/**
 * Your real resume files. Sarah keeps two — one with grad school, one without —
 * so this is a list with a default, not a single upload slot.
 *
 * Two things come out of an upload:
 *   1. the original bytes, kept verbatim. When an application has a file input,
 *      that is what gets attached. An employer should receive the resume you
 *      actually designed, not our re-render of it.
 *   2. structured data parsed out of it, which fills your profile and becomes
 *      the bullet bank the tailor selects from.
 */

export interface ResumeRow {
  id: number;
  label: string;
  filename: string;
  mime: string;
  is_default: number;
  created_at: string;
  parsed?: number;              // 0/1 — whether the PDF has been read yet
}

export interface ParsedResume {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  location?: string;
  linkedin?: string;
  github?: string;
  portfolio?: string;
  school?: string;
  degree?: string;
  gradMonth?: string;
  gpa?: string;
  skills?: string[];
  experience?: ExperienceBlock[];
  projects?: ExperienceBlock[];
}

export function listResumes(): ResumeRow[] {
  return all<ResumeRow>(
    `select id, label, filename, mime, is_default, created_at,
            (parsed is not null) as parsed
       from resumes order by is_default desc, created_at desc`);
}

export function getResumeFile(id: number) {
  return get<{ filename: string; mime: string; bytes: Uint8Array }>(
    `select filename, mime, bytes from resumes where id = ?`, id);
}

export function getResumeParsed(id: number) {
  return get<{ id: number; label: string; text: string; parsed: string }>(
    `select id, label, text, parsed from resumes where id = ?`, id);
}

export function defaultResume(): ResumeRow | undefined {
  return listResumes()[0];
}

export function setDefaultResume(id: number) {
  run(`update resumes set is_default = 0`);
  run(`update resumes set is_default = 1 where id = ?`, id);
  return listResumes();
}

export function deleteResume(id: number) {
  run(`delete from resumes where id = ?`, id);
  const rest = listResumes();
  if (rest.length && !rest.some((r) => r.is_default)) setDefaultResume(rest[0].id);
  return listResumes();
}

/** Store the upload. Parsing is a separate step so a missing API key can't lose your file. */
export function saveResume(
  label: string,
  filename: string,
  mime: string,
  bytes: Uint8Array,
): ResumeRow {
  const first = !get(`select 1 from resumes limit 1`);
  run(
    `insert into resumes (label, filename, mime, bytes, is_default) values (?,?,?,?,?)
     on conflict(label) do update set
       filename = excluded.filename, mime = excluded.mime, bytes = excluded.bytes,
       text = null, parsed = null, created_at = datetime('now')`,
    label, filename, mime, bytes, first ? 1 : 0,
  );
  logEvent("resume", `uploaded "${label}" (${filename})`);
  return get<ResumeRow>(
    `select id, label, filename, mime, is_default, created_at from resumes where label = ?`,
    label)!;
}

const PARSE_SYSTEM = `You extract structured data from a resume. Transcribe, never embellish.

HARD RULES:
- Copy bullet text essentially verbatim. Fix only obvious PDF extraction artifacts
  (broken hyphenation, doubled spaces, ligatures). Do not rewrite, improve, shorten,
  or "punch up" anything.
- Never invent a number, employer, date, technology, or achievement. If a field is
  absent from the resume, omit the key entirely. Do not guess.
- Preserve the applicant's own wording and ordering.

Give every bullet a short stable id: the org slug plus an index, e.g. "acme-1", "acme-2".

Return JSON only:
{
  "firstName": "", "lastName": "", "email": "", "phone": "", "location": "",
  "linkedin": "", "github": "", "portfolio": "",
  "school": "", "degree": "", "gradMonth": "YYYY-MM", "gpa": "",
  "skills": ["..."],
  "experience": [
    {"org":"", "role":"", "dates":"", "location":"",
     "bullets":[{"id":"", "text":"", "tags":["..."]}]}
  ],
  "projects": [ same shape as experience ]
}
"tags" are 2-5 lowercase technology/skill keywords you can see in that bullet.
"gradMonth" must be YYYY-MM; derive it from the graduation date shown.`;

/** Parse an uploaded resume with Claude, which reads the PDF directly. */
export async function parseResume(id: number): Promise<ParsedResume> {
  const row = get<{ filename: string; mime: string; bytes: Uint8Array }>(
    `select filename, mime, bytes from resumes where id = ?`, id);
  if (!row) throw new Error("resume not found");

  const b64 = Buffer.from(row.bytes).toString("base64");
  const raw = row.mime === "application/pdf"
    ? await askWithPdf(PARSE_SYSTEM, b64, "Extract this resume.", 8000)
    : await ask(PARSE_SYSTEM, Buffer.from(row.bytes).toString("utf8").slice(0, 40_000), 8000);

  const parsed = extractJson<ParsedResume>(raw);
  run(`update resumes set parsed = ? where id = ?`, JSON.stringify(parsed), id);
  logEvent("resume", `parsed resume #${id}`);
  return parsed;
}

function extractJson<T>(s: string): T {
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : s;
  const start = body.search(/[[{]/);
  if (start === -1) throw new Error("No JSON found in model response");
  const end = Math.max(body.lastIndexOf("]"), body.lastIndexOf("}"));
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/**
 * Fold parsed resume data into the profile.
 *
 * Only fills blanks by default — your hand-edited profile wins over a PDF
 * extraction, because you know which of the two is right. `overwrite` is the
 * explicit "yes, trust the resume" path.
 */
export function applyParsedToProfile(parsed: ParsedResume, overwrite = false): Profile {
  const p = loadProfile();
  if (!p) throw new Error("no profile loaded");

  const take = <K extends keyof Profile>(k: K, v: unknown) => {
    if (v === undefined || v === null || v === "") return;
    if (overwrite || !p[k] || (Array.isArray(p[k]) && !(p[k] as unknown[]).length)) {
      (p as any)[k] = v;
    }
  };

  take("firstName", parsed.firstName);
  take("lastName", parsed.lastName);
  take("email", parsed.email);
  take("phone", parsed.phone);
  take("location", parsed.location);
  take("linkedin", parsed.linkedin);
  take("github", parsed.github);
  take("portfolio", parsed.portfolio);
  take("school", parsed.school);
  take("degree", parsed.degree);
  take("gradMonth", parsed.gradMonth);
  take("gpa", parsed.gpa);

  // Skills and experience are additive — merge rather than replace, so a
  // second resume upload widens the bullet bank instead of clobbering it.
  if (parsed.skills?.length) {
    const seen = new Set(p.skills.map((s) => s.toLowerCase()));
    for (const s of parsed.skills) if (!seen.has(s.toLowerCase())) { p.skills.push(s); seen.add(s.toLowerCase()); }
  }
  const mergeBlocks = (into: ExperienceBlock[], from?: ExperienceBlock[]) => {
    for (const blk of from ?? []) {
      const existing = into.find((e) => e.org?.toLowerCase() === blk.org?.toLowerCase()
        && e.role?.toLowerCase() === blk.role?.toLowerCase());
      if (!existing) { into.push(blk); continue; }
      const ids = new Set(existing.bullets.map((b) => b.id));
      for (const b of blk.bullets ?? []) if (!ids.has(b.id)) existing.bullets.push(b);
    }
  };
  mergeBlocks(p.experience, parsed.experience);
  mergeBlocks(p.projects, parsed.projects);

  saveProfile(p);
  logEvent("resume", "profile updated from resume");
  return p;
}
