-- jobsweep schema (SQLite / node:sqlite)
-- Zero-setup by design: no server, no account, one file at data/jobsweep.db

pragma journal_mode = WAL;
pragma foreign_keys = ON;

create table if not exists jobs (
  id            integer primary key autoincrement,
  hash          text unique not null,      -- dedupe: sha256(company|title|location)
  company       text not null,
  title         text not null,
  location      text,
  remote        integer not null default 0,
  url           text not null,
  ats           text,                      -- greenhouse | lever | ashby | smartrecruiters | simplify
  source        text,                      -- which worker found it
  description   text,
  role_type     text,                      -- intern | new_grad | unknown
  sponsorship   text,                      -- from Simplify feeds when present
  fit_score     integer not null default 0,
  fit_reasons   text,                      -- JSON array of strings, why it scored that way
  posted_at     text,
  discovered_at text not null default (datetime('now'))
);

create table if not exists applications (
  id            integer primary key autoincrement,
  job_id        integer not null unique references jobs(id) on delete cascade,
  status        text not null default 'discovered',
  -- discovered -> queued -> tailored -> ready_to_apply -> applied
  --            -> confirmed -> oa -> interview -> offer / rejected / ghosted / archived
  starred       integer not null default 0,
  notes         text,
  resume_json   text,                      -- tailored bullet selection
  cover_letter  text,
  applied_at    text,
  updated_at    text not null default (datetime('now')),
  created_at    text not null default (datetime('now'))
);

-- Append-only audit trail. Powers the activity ticker and the funnel analytics.
create table if not exists events (
  id         integer primary key autoincrement,
  job_id     integer references jobs(id) on delete cascade,
  kind       text not null,               -- discovered | status_change | tailored | note | ingest_run
  detail     text,
  created_at text not null default (datetime('now'))
);

-- Editable from the UI (Settings.exe), seeded from companies.json
create table if not exists companies (
  id       integer primary key autoincrement,
  name     text not null,
  ats      text not null,
  slug     text not null,
  enabled  integer not null default 1,
  last_ok  text,
  last_err text,
  unique (ats, slug)
);

create table if not exists settings (
  key   text primary key,
  value text not null
);

-- Single-row profile blob: the "fill it out once" data.
create table if not exists profile (
  id   integer primary key check (id = 1),
  json text not null
);

-- Your actual resume files. Sarah keeps two (with and without grad school), so
-- this is a list, not a single row. `parsed` is the structured profile data
-- extracted from the PDF; `bytes` is the original, which is what actually gets
-- attached to applications — an ATS should receive the real thing, not a
-- re-render of it.
create table if not exists resumes (
  id         integer primary key autoincrement,
  label      text not null unique,      -- "With grad school" / "Standard"
  filename   text not null,
  mime       text not null default 'application/pdf',
  bytes      blob not null,
  text       text,                      -- extracted plain text, for tailoring
  parsed     text,                      -- JSON: contact, education, experience, skills
  is_default integer not null default 0,
  created_at text not null default (datetime('now'))
);

create index if not exists idx_jobs_discovered on jobs(discovered_at desc);
create index if not exists idx_jobs_fit        on jobs(fit_score desc);
create index if not exists idx_apps_status     on applications(status);
create index if not exists idx_events_created  on events(created_at desc);
