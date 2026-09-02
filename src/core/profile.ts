import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, get, run } from "../db/db.ts";

export interface Bullet {
  id: string;
  text: string;
  /** Tags used for JD matching, e.g. ["python","distributed systems"] */
  tags: string[];
}

export interface ExperienceBlock {
  org: string;
  role: string;
  dates: string;
  location?: string;
  bullets: Bullet[];
}

export interface Profile {
  // --- Identity: used to autofill application forms ---
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  linkedin?: string;
  github?: string;
  portfolio?: string;

  // --- Extra form fields. Applications ask for these constantly, and every
  //     one you store here is one you never type again. ---
  state?: string;
  zip?: string;
  country?: string;             // defaults to "United States" when filling
  discipline?: string;          // major, when a form asks separately from degree
  pronouns?: string;
  howHeard?: string;            // "Company website", "LinkedIn", …

  // --- Eligibility: used as hard filters, not soft scoring ---
  gradMonth: string;            // "2027-06"
  degree: string;               // "BA Computer Science"
  school: string;
  gpa?: string;
  workAuthorized: boolean;      // authorized to work in the US
  needsSponsorship: boolean;    // will you now/in future require sponsorship

  // --- Preferences: drive fit score ---
  roleTypes: ("intern" | "new_grad")[];
  targetTitles: string[];       // things you'd actually take
  skills: string[];             // matched against the JD text
  preferredLocations: string[]; // "New York", "Remote", "Boston"
  remoteOk: boolean;
  locationStrict?: boolean;     // hide anything not in preferredLocations outright
  blockedCompanies: string[];
  blockedKeywords: string[];    // e.g. "clearance", "PhD"

  // --- Resume bullet bank: MORE bullets than fit on one page ---
  experience: ExperienceBlock[];
  projects: ExperienceBlock[];

  // --- Voice: distilled from your own writing, for cover letters ---
  voiceSamples: string[];
  voiceCard?: string;
}

export function loadProfile(): Profile | null {
  // DB copy wins (edited in the UI); fall back to profile.json on disk.
  const row = get<{ json: string }>(`select json from profile where id = 1`);
  if (row) return JSON.parse(row.json) as Profile;

  for (const f of ["profile.json", "profile.example.json"]) {
    const p = join(ROOT, f);
    if (existsSync(p)) {
      const parsed = JSON.parse(readFileSync(p, "utf8")) as Profile;
      saveProfile(parsed);
      return parsed;
    }
  }
  return null;
}

export function saveProfile(p: Profile) {
  run(
    `insert into profile (id, json) values (1, ?)
     on conflict(id) do update set json = excluded.json`,
    JSON.stringify(p, null, 2),
  );
}

/** Every bullet across experience + projects, flattened. */
export function allBullets(p: Profile): Bullet[] {
  return [...p.experience, ...p.projects].flatMap((b) => b.bullets);
}
