-- jobsweep schema (Postgres)

create table if not exists jobs (
  id            bigserial primary key,
  hash          text unique not null,          -- dedupe key: sha256(company|title|location)
  company       text not null,
  title         text not null,
  location      text,
  remote        boolean default false,
  url           text not null,
  ats           text,                           -- greenhouse | lever | ashby | ...
  description   text,
  role_type     text,                           -- intern | new_grad | unknown
  fit_score     int default 0,
  posted_at     timestamptz,
  discovered_at timestamptz default now()
);

create table if not exists applications (
  id           bigserial primary key,
  job_id       bigint references jobs(id) on delete cascade,
  status       text not null default 'discovered',
  -- discovered -> queued -> tailored -> ready_to_apply -> applied
  --            -> confirmed -> oa -> interview -> offer / rejected / ghosted
  notes        text,
  resume_path  text,
  cover_letter text,
  updated_at   timestamptz default now(),
  created_at   timestamptz default now()
);

create index if not exists idx_jobs_discovered on jobs(discovered_at desc);
create index if not exists idx_apps_status on applications(status);
