import type { Profile, Bullet } from "./profile.ts";
import { allBullets } from "./profile.ts";
import { get, run, logEvent } from "../db/db.ts";

/**
 * Claude-powered tailoring. This is the ONLY part of JobSweep that needs an
 * API key or an npm install — everything else runs dependency-free, so the
 * app degrades cleanly instead of breaking when the key is missing.
 */

const MODEL = "claude-opus-5";

export class TailorUnavailable extends Error {}

async function client() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new TailorUnavailable(
      "No ANTHROPIC_API_KEY set. Add one to .env to enable resume tailoring and cover letters.",
    );
  }
  try {
    const mod = await import("@anthropic-ai/sdk");
    const Anthropic = mod.default;
    return new Anthropic();
  } catch {
    throw new TailorUnavailable(
      "The Anthropic SDK isn't installed. Run `npm install` to enable AI features.",
    );
  }
}

async function send(system: string, content: any, maxTokens: number): Promise<string> {
  const c = await client();
  // Streamed: resume parsing can run long enough to trip the non-streaming
  // request timeout on a dense two-page PDF.
  const stream = c.messages.stream({
    model: MODEL,
    max_tokens: maxTokens,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium" },
    system,
    messages: [{ role: "user", content }],
  });
  const res = await stream.finalMessage();
  if (res.stop_reason === "refusal") {
    throw new Error(`Model declined: ${res.stop_details?.explanation ?? "no reason given"}`);
  }
  return res.content
    .filter((b: any) => b.type === "text")
    .map((b: any) => b.text)
    .join("")
    .trim();
}

export async function ask(system: string, user: string, maxTokens = 4000): Promise<string> {
  return send(system, user, maxTokens);
}

/** Same, but hands Claude a PDF to read directly — no local text extraction. */
export async function askWithPdf(
  system: string,
  base64Pdf: string,
  instruction: string,
  maxTokens = 8000,
): Promise<string> {
  return send(system, [
    { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64Pdf } },
    { type: "text", text: instruction },
  ], maxTokens);
}

/** Pull the first JSON object/array out of a response, tolerating code fences. */
function extractJson<T>(s: string): T {
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : s;
  const start = body.search(/[[{]/);
  if (start === -1) throw new Error("No JSON found in model response");
  const end = Math.max(body.lastIndexOf("]"), body.lastIndexOf("}"));
  return JSON.parse(body.slice(start, end + 1)) as T;
}

// ---------------------------------------------------------------------------
// Voice card — distilled once from your writing samples, then reused.
// ---------------------------------------------------------------------------

const VOICE_SYSTEM = `You analyse a person's writing and produce a compact "voice card".
Describe, in at most 120 words: typical sentence length, formality, rhythm, how they
open and close, characteristic word choices, and — importantly — words or constructions
they would never use. Be concrete and specific. Output the card only, no preamble.`;

export async function buildVoiceCard(p: Profile): Promise<string> {
  const samples = (p.voiceSamples ?? []).filter((s) => s && s.trim().length > 40);
  if (!samples.length) {
    throw new TailorUnavailable("Add at least one substantial writing sample to your profile first.");
  }
  return ask(VOICE_SYSTEM, samples.map((s, i) => `--- Sample ${i + 1} ---\n${s}`).join("\n\n"), 1000);
}

// ---------------------------------------------------------------------------
// Resume tailoring — SELECTION, not invention.
// ---------------------------------------------------------------------------

const RESUME_SYSTEM = `You select resume bullets for a specific job application.

HARD RULES — these are not stylistic preferences:
- You may ONLY choose from the provided bullet bank. Never write a new bullet.
- Never alter facts, numbers, employers, dates, or technologies in a bullet.
- Light rewording for concision is allowed ONLY if every fact stays identical.
- If the bank is thin for this job, select fewer bullets. Do not pad.

This resume represents a real person to a real employer. A fabricated bullet is a
serious harm, not a creative liberty.

Return JSON only, shape:
{"selected":[{"id":"<bullet id>","reason":"<8 words max>"}],"summary":"<one sentence on the angle you took>"}
Order "selected" strongest-first for this specific job.`;

export interface TailoredResume {
  selected: { id: string; reason: string; text: string }[];
  summary: string;
  omitted: number;
}

export async function tailorResume(
  p: Profile,
  job: { title: string; company: string; description: string | null },
  limit = 12,
): Promise<TailoredResume> {
  const bank = allBullets(p);
  if (!bank.length) throw new TailorUnavailable("Your bullet bank is empty — add experience in Profile.");

  const user = [
    `JOB: ${job.title} at ${job.company}`,
    `DESCRIPTION:\n${(job.description ?? "(none provided)").slice(0, 6000)}`,
    ``,
    `BULLET BANK (choose at most ${limit}):`,
    ...bank.map((b) => `- [${b.id}] ${b.text}  (tags: ${b.tags.join(", ")})`),
  ].join("\n");

  const raw = await ask(RESUME_SYSTEM, user, 3000);
  const parsed = extractJson<{ selected: { id: string; reason: string }[]; summary: string }>(raw);

  const byId = new Map(bank.map((b) => [b.id, b]));
  const selected = (parsed.selected ?? [])
    .filter((s) => byId.has(s.id))          // drop hallucinated ids outright
    .slice(0, limit)
    .map((s) => ({ id: s.id, reason: s.reason, text: byId.get(s.id)!.text }));

  return { selected, summary: parsed.summary ?? "", omitted: bank.length - selected.length };
}

// ---------------------------------------------------------------------------
// Cover letter
// ---------------------------------------------------------------------------

const COVER_SYSTEM = `You draft a short cover letter in the applicant's own voice.

Rules:
- 150 words maximum. Nobody reads more.
- Use ONLY facts present in the applicant profile. Invent nothing —
  no fake enthusiasm about products they haven't used, no invented experience.
- Match the voice card exactly. If the voice card says they'd never use a word, don't.
- No "I am writing to express my interest". No "I would be thrilled".
- Concrete over effusive: one specific reason this role fits, one specific thing they built.
- Plain paragraphs. No greeting line, no sign-off — those get added by the form.

Output the letter body only.`;

export async function writeCoverLetter(
  p: Profile,
  job: { title: string; company: string; description: string | null },
  extraInstruction?: string,
): Promise<string> {
  const voice = p.voiceCard ?? (p.voiceSamples ?? []).join("\n\n").slice(0, 2000);
  const bank = allBullets(p);

  const user = [
    `JOB: ${job.title} at ${job.company}`,
    `DESCRIPTION:\n${(job.description ?? "(none provided)").slice(0, 4000)}`,
    ``,
    `APPLICANT: ${p.firstName} ${p.lastName}, ${p.degree} at ${p.school}, graduating ${p.gradMonth}.`,
    `WHAT THEY'VE DONE:`,
    ...bank.slice(0, 20).map((b) => `- ${b.text}`),
    ``,
    `VOICE CARD / SAMPLES:\n${voice || "(none — write plainly and concretely)"}`,
    extraInstruction ? `\nADDITIONAL INSTRUCTION FROM THE APPLICANT: ${extraInstruction}` : "",
  ].join("\n");

  return ask(COVER_SYSTEM, user, 1500);
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export function saveTailoring(jobId: number, resume: TailoredResume | null, cover: string | null) {
  const cur = get<{ resume_json: string; cover_letter: string }>(
    `select resume_json, cover_letter from applications where job_id = ?`, jobId);
  run(
    `update applications
        set resume_json = ?, cover_letter = ?,
            status = case when status in ('discovered','queued') then 'tailored' else status end,
            updated_at = datetime('now')
      where job_id = ?`,
    resume ? JSON.stringify(resume) : (cur?.resume_json ?? null),
    cover ?? (cur?.cover_letter ?? null),
    jobId,
  );
  logEvent("tailored", resume ? `resume (${resume.selected.length} bullets)` : "cover letter", jobId);
}
