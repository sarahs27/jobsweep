import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, "..", "..");
const DB_PATH = process.env.JOBSWEEP_DB ?? join(ROOT, "data", "jobsweep.db");

let _db: DatabaseSync | null = null;

export function db(): DatabaseSync {
  if (_db) return _db;
  mkdirSync(dirname(DB_PATH), { recursive: true });
  _db = new DatabaseSync(DB_PATH);
  _db.exec(readFileSync(join(here, "schema.sql"), "utf8"));
  return _db;
}

export function all<T = any>(sql: string, ...params: any[]): T[] {
  return db().prepare(sql).all(...params) as T[];
}

export function get<T = any>(sql: string, ...params: any[]): T | undefined {
  return db().prepare(sql).get(...params) as T | undefined;
}

export function run(sql: string, ...params: any[]) {
  return db().prepare(sql).run(...params);
}

export function logEvent(kind: string, detail: string, jobId?: number) {
  run(`insert into events (job_id, kind, detail) values (?, ?, ?)`, jobId ?? null, kind, detail);
}

/** Settings are key/value strings with typed accessors and defaults. */
export const DEFAULT_SETTINGS: Record<string, string> = {
  pollIntervalMinutes: "10",
  minFitScore: "35",
  autoArchiveBelow: "20",
  ghostAfterDays: "21",
  theme: "glam",
  crt: "1",
  sound: "1",
  cursorTrail: "0",
  mascot: "1",
  marqueeSpeed: "45",          // pixels per second — lower is slower/readable
};

export function getSetting(key: string): string {
  const row = get<{ value: string }>(`select value from settings where key = ?`, key);
  return row?.value ?? DEFAULT_SETTINGS[key] ?? "";
}

export function getSettings(): Record<string, string> {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of all<{ key: string; value: string }>(`select key, value from settings`)) {
    out[r.key] = r.value;
  }
  return out;
}

export function setSetting(key: string, value: string) {
  run(
    `insert into settings (key, value) values (?, ?)
     on conflict(key) do update set value = excluded.value`,
    key,
    String(value),
  );
}

export function num(key: string): number {
  const n = Number(getSetting(key));
  return Number.isFinite(n) ? n : 0;
}
