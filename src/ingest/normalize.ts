import { createHash } from "node:crypto";

export interface Job {
  hash: string;
  company: string;
  title: string;
  location: string | null;
  remote: boolean;
  url: string;
  ats: string;
  source: string;
  description: string | null;
  roleType: "intern" | "new_grad" | "unknown";
  sponsorship: string | null;
  postedAt: string | null;
}

export function makeHash(company: string, title: string, location: string | null): string {
  return createHash("sha256")
    .update(`${company}|${title}|${location ?? ""}`.toLowerCase())
    .digest("hex");
}

export function classifyRole(title: string): Job["roleType"] {
  const t = title.toLowerCase();
  if (/\bintern(ship)?\b|\bco-?op\b|\bsummer\s*20\d\d\b/.test(t)) return "intern";
  if (/\bnew ?grad(uate)?\b|\buniversity grad|\bentry[- ]level\b|\bearly career\b|\bcampus\b|\b(20\d\d)\s*grad/.test(t)) {
    return "new_grad";
  }
  // "Software Engineer I" / "Associate Software Engineer" are effectively new-grad.
  if (/\b(associate|junior)\b.*\b(engineer|developer|analyst|scientist)\b/.test(t)) return "new_grad";
  if (/\bengineer\s+(i|1)\b/.test(t)) return "new_grad";
  return "unknown";
}

/** Strip HTML down to readable text — Greenhouse returns escaped HTML. */
export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  return decodeEntities(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|h\d|ul|ol)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘",
  rdquo: "”", ldquo: "“", bull: "•", middot: "·", trade: "™",
  reg: "®", copy: "©", deg: "°", eacute: "é", times: "×",
};

/** Decodes named + numeric HTML entities. Job descriptions are full of them. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code) : m;
    }
    return NAMED[body.toLowerCase()] ?? m;
  });
}

const SENIOR = /\b(senior|staff|principal|lead|director|manager|head of|vp|architect|sr\.?)\b/i;
const ENGISH = /(software|engineer|developer|\bswe\b|data|machine learning|\bml\b|\bai\b|backend|back-end|frontend|front-end|full ?stack|infrastructure|platform|security|research|quant|product manager|\bpm\b|analyst|scientist)/i;

/**
 * First-pass relevance gate applied at ingest time so the DB stays small.
 * Intentionally generous — the fit score does the real ranking downstream.
 */
export function isRelevant(title: string): boolean {
  if (SENIOR.test(title)) return false;
  if (!ENGISH.test(title)) return false;
  return true;
}

export function isRemote(location: string | null): boolean {
  return /remote|anywhere|distributed/i.test(location ?? "");
}
