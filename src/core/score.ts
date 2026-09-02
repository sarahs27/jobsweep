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

/**
 * Cities go by several names, and a board almost never uses the one you typed.
 * "New York City" must match a posting that says "New York, NY"; "SF" must match
 * "San Francisco, CA". Each group below is one place — matching any spelling in
 * the group counts as matching the place.
 */
const ALIASES: string[][] = [
  ["new york", "new york city", "nyc", "manhattan", "brooklyn", "ny, ny"],
  ["san francisco", "sf", "bay area", "south bay", "peninsula", "sfo"],
  ["palo alto", "mountain view", "menlo park", "sunnyvale", "santa clara", "san jose", "cupertino"],
  ["los angeles", "la", "santa monica", "culver city", "venice"],
  ["seattle", "bellevue", "redmond", "kirkland"],
  ["boston", "cambridge, ma", "somerville"],
  ["washington", "washington dc", "washington, d.c.", "dc", "d.c.", "arlington", "mclean", "reston"],
  ["austin", "atx"],
  ["chicago", "chi"],
  ["remote", "anywhere", "distributed", "work from home"],
];

/** Every spelling of the place(s) `want` names, including `want` itself. */
function expand(want: string): string[] {
  const w = norm(want);
  const group = ALIASES.find((g) => g.includes(w));
  return group ? [...new Set([w, ...group])] : [w];
}

/** Public form of `expand`, for the SQL-side location filter. */
export function locationAliases(want: string): string[] {
  return expand(want);
}

const rx = (s: string) => new RegExp(`(^|[^a-z0-9])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i");

/**
 * Does a posting's location line name a place you want? Returns the preference
 * it matched, or null.
 *
 * A posting listed in several cities matches if *any* of them is one of yours —
 * "New York, NY • San Francisco, CA" counts as New York, which is the point.
 * Matching is on word boundaries, not substrings, because the short aliases are
 * landmines: plain `includes("la")` matches Atlanta, Dallas and Portland.
 */
export function locationMatches(location: string | null, wants: string[]): string | null {
  if (!location) return null;
  const loc = norm(location);
  for (const want of wants) {
    if (!want) continue;
    if (expand(want).some((alias) => rx(alias).test(loc))) return want;
  }
  return null;
}

function isForeign(location: string | null, p: Profile): boolean {
  if (!location) return false;
  // An explicit *place* preference wins — if you list "London", London is fine.
  // A generic "remote" preference must NOT whitelist "Remote Poland".
  const places = p.preferredLocations.filter((l) => l && !/^(remote|anywhere|hybrid)$/i.test(l.trim()));
  if (locationMatches(location, places)) return false;
  return FOREIGN.test(location);
}

/** The places you named, minus the "remote"/"anywhere" pseudo-locations. */
export function realPlaces(p: Profile): string[] {
  return p.preferredLocations.filter((l) => l && !/^(remote|anywhere|hybrid)$/i.test(l.trim()));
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
  // Optional, off by default: treat your preferred locations as a wall rather
  // than a nudge. Without it a great SF-only role can out-score a good local one
  // on title and skills, and you scroll past cities you'd never move to.
  // A role listed in several cities still passes if one of them is yours.
  if (p.locationStrict && realPlaces(p).length) {
    const ok = locationMatches(job.location, p.preferredLocations) ||
               (job.remote && p.remoteOk) ||
               !job.location;
    if (!ok) {
      return { score: 0, reasons: [`Not in your locations (${job.location})`], blocked: true };
    }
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
  const locHit = locationMatches(job.location, p.preferredLocations);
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
    } else if (days > 730) {
      // Boards like Lever report when the req was *first opened*, and some
      // companies leave an evergreen one open for years. A flat penalty let a
      // five-year-old req tie a three-month-old one, so it scales.
      score -= 45;
      reasons.push(`-45 posting is ${Math.floor(days / 365)}y old`);
    } else if (days > 365) {
      score -= 30;
      reasons.push("-30 posting is over a year old");
    } else if (days > 180) {
      score -= 20;
      reasons.push("-20 posting is 6+ months old");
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
