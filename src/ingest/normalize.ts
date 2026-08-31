import { createHash } from "node:crypto";

export interface Job {
  hash: string;
  company: string;
  title: string;
  location: string | null;
  remote: boolean;
  url: string;
  ats: string;
  description: string | null;
  roleType: "intern" | "new_grad" | "unknown";
  postedAt: string | null;
}

export function makeHash(company: string, title: string, location: string | null): string {
  return createHash("sha256")
    .update(`${company}|${title}|${location ?? ""}`.toLowerCase())
    .digest("hex");
}

export function classifyRole(title: string): Job["roleType"] {
  const t = title.toLowerCase();
  if (/\bintern(ship)?\b|\bco-?op\b|\bsummer\b/.test(t)) return "intern";
  if (/\bnew ?grad\b|\bgraduate\b|\buniversity\b|\bentry[- ]level\b|\bearly career\b/.test(t)) return "new_grad";
  return "unknown";
}

// Crude first-pass relevance filter for early-career SWE-ish roles.
// Replace with embedding similarity against your resume in Phase 2.
export function isRelevant(title: string): boolean {
  const early = classifyRole(title) !== "unknown";
  const eng = /(software|engineer|developer|\bswe\b|data|\bml\b|backend|frontend|full ?stack)/i.test(title);
  return early && eng;
}
