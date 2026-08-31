# 💿 jobsweep

A Y2K-styled job-application **aggregator + tailoring** tool for internships and new-grad roles.
It sweeps public ATS job boards into one feed, scores fit against your resume, and (later)
drafts a tailored resume + a short cover letter per role. **Aggregator-first MVP** — the
flashy autofill stuff is v2 on purpose (see below).

> Built because applying to hundreds of jobs by hand is a soul-crushing waste of a good candidate's time.

---

## Two deliberate design decisions (read these before you "improve" them)

1. **Auto-fill, never auto-submit.** LinkedIn/Indeed/Workday ToS prohibit automated
   submission and detection gets accounts banned. The winning UX is *one-click apply with
   human confirmation*: the tool does 100% of the work, you glance and hit submit. Safer,
   and a better interview story than a bot that silently fires off 200 half-wrong apps.
2. **Poll every ~10 minutes, not every few seconds.** Jobs post a few times an *hour*.
   Sub-minute polling just earns you a rate-limit ban. The interval is configurable
   (`POLL_INTERVAL_MINUTES`, min 5) so you keep the knob without the footgun.

---

## Architecture

```
┌─ ingest workers ─┐   ┌─ core ──────────┐   ┌─ surfaces ────┐
│ Greenhouse  ✅   │   │ Postgres        │   │ dashboard     │
│ Lever       ✅   │──▶│ dedupe + score  │──▶│ (Y2K skin)    │
│ Ashby       ⬜   │   │ Claude tailor   │   │ browser ext   │
│ SmartRecruiters⬜│   │ status machine  │   │ (autofill) v2 │
│ USAJOBS/Adzuna⬜ │   └─────────────────┘   └───────────────┘
│ GitHub lists ⬜  │            ▲
│ HN Who's Hiring⬜ │      Gmail API (readonly, v2)
└──────────────────┘
```

**Stack:** TypeScript + Node + Postgres (Neon free tier). Dashboard later in Next.js on
Vercel free. Claude API for tailoring. Playwright + browser extension for autofill (v2).

### Why ATS public APIs?
Most startups and mid-size companies run one of four ATSs, and several expose **public JSON
with no API key**. That's the whole trick — huge coverage without scraping:

| Source          | Endpoint                                                          | Key? |
|-----------------|------------------------------------------------------------------|------|
| Greenhouse      | `boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`     | no   |
| Lever           | `api.lever.co/v0/postings/{slug}?mode=json`                       | no   |
| Ashby           | `api.ashbyhq.com/posting-api/job-board/{org}`                     | no   |
| SmartRecruiters | `api.smartrecruiters.com/v1/companies/{co}/postings`             | no   |
| USAJOBS         | `data.usajobs.gov/api/search`                                     | free |
| Adzuna          | `api.adzuna.com/v1/api/jobs/us/search/1`                          | free |

You need a **company list** (`companies.json`) — seed it from
[SimplifyJobs/New-Grad-Positions](https://github.com/SimplifyJobs/New-Grad-Positions) and
[SimplifyJobs/Summer2026-Internships](https://github.com/SimplifyJobs/Summer2026-Internships).

---

## Quickstart (on your own machine)

```bash
# 0. prerequisites: Node 18+ and a Postgres URL (grab a free one at neon.tech)
npm install

# 1. configure
cp .env.example .env      # paste your DATABASE_URL

# 2. create tables
npm run db:init

# 3. sweep the boards
npm run ingest            # fetch -> filter -> dedupe -> insert new roles
```

Then query what landed:
```sql
select company, title, role_type, url from jobs order by discovered_at desc limit 20;
```

---

## Roadmap (ship something working at every step)

| Step | What | Status |
|------|------|--------|
| 0 | Repo + scaffold + schema + Greenhouse/Lever ingest | ✅ done |
| 1 | More sources (Ashby, SmartRecruiters, SimplifyJobs lists) | ⬜ |
| 2 | Profile + resume-as-JSON "bullet bank" + fit scoring (embeddings) | ⬜ |
| 3 | Claude tailoring (SELECTS bullets, never invents) + cover letters + PDF | ⬜ |
| 4 | Y2K dashboard skin (98.css windows, CRT scanlines, hit counter) | ⬜ |
| 5 | Gmail readonly: classify confirmations/rejections/OA invites, backfill | ⬜ |
| 6 | Playwright autofill adapters (Greenhouse/Lever) — **fill, stop before submit** | ⬜ |
| 7 | Browser extension autofill for Workday/bespoke pages | ⬜ |

**Steps 0–4 alone are portfolio-worthy and genuinely useful.** Everything after is upside.

### Resume tailoring, the safe way (Step 3)
Store your resume as structured JSON (`experiences[].bullets[]`, `projects[]`, `skills[]`) —
a *bullet bank* with more bullets than fit on one page. The LLM's job is **selection and
re-ordering, not invention**: "given this JD and this bullet bank, pick + rank the best 12."
No new facts/numbers ever. Render to PDF from a template. Show a diff vs. your base resume.

---

## Notes
- Personal project. Nothing here is company code or company data.
- `.env` is gitignored — keys live in your password manager, not the repo.
