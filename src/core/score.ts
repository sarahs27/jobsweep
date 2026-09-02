import type { Job } from "../ingest/normalize.ts";
import type { Profile } from "./profile.ts";

export interface Fit {
  score: number;      // 0-100
  reasons: string[];  // human-readable, shown in the UI
  blocked: boolean;   // hard filter tripped -> auto-archive
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * "Remote Poland" is not a remote job you can take on US work authorization.
 * Bare "Remote" is assumed domestic; a named foreign country is not.
 */
const FOREIGN = new RegExp(
  "\\b(" + [
    "poland", "spain", "portugal", "germany", "france", "netherlands", "ireland",
    "united kingdom", "u\\.k\\.", "\\buk\\b", "england", "scotland", "london",
    "india", "bangalore", "bengaluru", "hyderabad", "pune", "chennai", "gurgaon", "noida",
    "china", "beijing", "shanghai", "shenzhen", "singapore", "japan", "tokyo",
    "korea", "seoul", "australia", "sydney", "melbourne", "new zealand",
    "brazil", "sao paulo", "mexico", "mexico city", "argentina", "colombia", "chile",
    "canada", "toronto", "vancouver", "montreal", "ottawa",
    "israel", "tel aviv", "\\buae\\b", "dubai", "abu dhabi", "saudi",
    "sweden", "stockholm", "norway", "denmark", "copenhagen", "finland", "helsinki",
    "switzerland", "zurich", "austria", "vienna", "belgium", "brussels",
    "italy", "milan", "rome", "romania", "bucharest", "czech", "prague",
    "hungary", "budapest", "ukraine", "turkey", "istanbul", "egypt", "nigeria",
    "south africa", "kenya", "philippines", "manila", "vietnam", "indonesia",
    "malaysia", "thailand", "taiwan", "hong kong", "emea", "apac", "latam",
  ].join("|") + ")\\b", "i");

function isForeign(location: string | null, p: Profile): boolean {
  if (!location) return false;
  // An explicit *place* preference wins — if you list "London", London is fine.
  // A generic "remote" preference must NOT whitelist "Remote Poland".
  const places = p.preferredLocations.filter((l) => l && !/^(remote|anywhere|hybrid)$/i.test(l.trim()));
  if (places.some((l) => norm(location).includes(norm(l)))) return false;
  return FOREIGN.test(location);
}

/**
 * Transparent, deterministic scoring. Deliberately NOT a black box:
 * every point is attributable to a reason string the UI can show you.
 * Hard filters (blocked) short-circuit to score 0.
 */
export function scoreJob(job: Job, p: Profile): Fit {
  const reasons: string[] = [];
  const title = norm(job.title);
  const desc = norm(job.description ?? "");
  const hay = `${title} ${desc}`;
  const loc = norm(job.location ?? "");

  // ---------- Hard filters ----------
  if (p.blockedCompanies.some((c) => norm(job.company) === norm(c))) {
    return { score: 0, reasons: [`Blocked company: ${job.company}`], blocked: true };
  }
  const hitBlocked = p.blockedKeywords.find((k) => k && hay.includes(norm(k)));
  if (hitBlocked) {
    return { score: 0, reasons: [`Blocked keyword: "${hitBlocked}"`], blocked: true };
  }
  // Security clearance is a genuine hard stop for most students.
  if (/\b(active |ts\/sci|top secret)\b.*clearance|\bsecurity clearance\b/.test(hay)) {
    return { score: 0, reasons: ["Requires security clearance"], blocked: true };
  }
  // Advanced-degree-only roles.
  if (/\b(phd|ph\.d\.|doctorate)\b.*\b(required|must have)\b/.test(hay)) {
    return { score: 0, reasons: ["Requires PhD"], blocked: true };
  }
  // A US-authorized applicant who doesn't need sponsorship can't take a
  // foreign-based role, remote or not.
  if (p.workAuthorized && !p.needsSponsorship && isForeign(job.location, p)) {
    return { score: 0, reasons: [`Based outside the US (${job.location})`], blocked: true };
  }
  if (job.roleType !== "unknown" && !p.roleTypes.includes(job.roleType)) {
    return { score: 0, reasons: [`Role type ${job.roleType} not in your preferences`], blocked: true };
  }
  if (p.needsSponsorship && /\b(no sponsorship|not (able|be able) to sponsor|without sponsorship)\b/.test(hay)) {
    return { score: 0, reasons: ["Explicitly does not sponsor"], blocked: true };
  }
  if (job.sponsorship && /does not offer sponsorship|no sponsorship/i.test(job.sponsorship) && p.needsSponsorship) {
    return { score: 0, reasons: ["Feed flags: no sponsorship"], blocked: true };
  }

  // ---------- Soft scoring ----------
  let score = 0;

  // Role type is the single strongest signal for an early-career search.
  if (job.roleType === "intern" && p.roleTypes.includes("intern")) {
    score += 25;
    reasons.push("+25 internship");
  } else if (job.roleType === "new_grad" && p.roleTypes.includes("new_grad")) {
    score += 25;
    reasons.push("+25 new grad role");
  } else {
    score += 5;
    reasons.push("+5 role type unclear");
  }

  // Title match against the things you'd actually take.
  const titleHit = p.targetTitles.find((t) => t && title.includes(norm(t)));
  if (titleHit) {
    score += 20;
    reasons.push(`+20 title matches "${titleHit}"`);
  }

  // Skill overlap, capped so a keyword-stuffed JD can't dominate.
  const matched = p.skills.filter((s) => s && hay.includes(norm(s)));
  if (matched.length) {
    const pts = Math.min(25, matched.length * 5);
    score += pts;
    reasons.push(`+${pts} skills: ${matched.slice(0, 6).join(", ")}${matched.length > 6 ? "…" : ""}`);
  }

  // Location.
  const locHit = p.preferredLocations.find((l) => l && loc.includes(norm(l)));
  if (locHit) {
    score += 15;
    reasons.push(`+15 location: ${locHit}`);
  } else if (job.remote && p.remoteOk) {
    score += 12;
    reasons.push("+12 remote");
  } else if (loc) {
    score -= 5;
    reasons.push(`-5 location mismatch (${job.location})`);
  }

  // Freshness — new-grad roles fill fast, so recency is real signal.
  if (job.postedAt) {
    const days = (Date.now() - new Date(job.postedAt).getTime()) / 86_400_000;
    if (days <= 3) {
      score += 15;
      reasons.push("+15 posted in last 3 days");
    } else if (days <= 14) {
      score += 8;
      reasons.push("+8 posted in last 2 weeks");
    } else if (days > 90) {
      score -= 10;
      reasons.push("-10 posting is stale (90d+)");
    }
  }

  // Sponsorship-friendly signal.
  if (p.needsSponsorship && /\b(sponsor|visa|h-?1b|opt|cpt)\b/.test(hay) &&
      !/\bno sponsorship\b/.test(hay)) {
    score += 5;
    reasons.push("+5 mentions sponsorship/visa");
  }

  return { score: Math.max(0, Math.min(100, score)), reasons, blocked: false };
}
