# 💿 jobsweep

A Y2K-styled job-application **aggregator + tailoring** desktop for internships and
new-grad roles. It sweeps public ATS boards into one feed, scores every role against your
profile, drafts a tailored resume + short cover letter, and hands you a copy-paste sheet
for the application form. You click submit.

> Built because applying to hundreds of jobs by hand is a soul-crushing waste of a good
> candidate's time.

**~3,000 live early-career roles in about 80 seconds, from a cold start, with no signup.**

---

## Quickstart

Requires **Node 24+** (tested on 26.3). That's it — no database to provision, no
`npm install` needed to run it.

```bash
git clone https://github.com/sarahs27/jobsweep.git
cd jobsweep
cp profile.example.json profile.json   # then edit it — or edit it later in the UI
npm run init                           # create the SQLite db + seed the watchlist
npm run ingest                         # first sweep (~80s)
npm start                              # → http://localhost:4173
```

Optional, for resume tailoring and cover letters:

```bash
npm install                            # pulls @anthropic-ai/sdk
echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env
```

Without a key everything else still works — the tailor buttons just return a clear
"no key set" message instead of failing.

### Why there's nothing to install

Node 24+ ships three things this project leans on hard:

- **`node:sqlite`** — a built-in database. No Postgres, no Neon account, no connection string.
- **native TypeScript type-stripping** — `.ts` files run directly. No build step, no `dist/`.
- **built-in `fetch`** — no axios/node-fetch.

The only dependency in the entire project is the Anthropic SDK, and it's an
`optionalDependency` the core app degrades cleanly without.

> One consequence worth knowing: because Node strips types rather than compiling, relative
> imports use real `.ts` specifiers (`from "../db/db.ts"`), and TS syntax that *isn't*
> erasable — parameter properties, `enum`, `namespace` — will not run.
> `tsconfig.json` sets `erasableSyntaxOnly` so `npm run typecheck` catches that for you.

---

## Two deliberate design decisions (read these before you "improve" them)

1. **Auto-fill, never auto-submit.** LinkedIn/Indeed/Workday ToS prohibit automated
   submission, and detection gets accounts banned. The tool does 100% of the work up to
   the submit button; you glance and click. Safer, and a better interview story than a bot
   that silently fires off 200 half-wrong applications.
2. **Sweep every ~10 minutes, not every few seconds.** Jobs post a few times an *hour*.
   Sub-minute polling just earns a rate-limit ban. The interval is a slider in Settings
   (floor: 5 min) so you keep the knob without the footgun, and the running server
   re-reads it every tick — no restart.

A third, quieter one: **the resume tailor selects, it never invents.** It picks and
lightly rephrases bullets from the bank in your profile, and any bullet id the model
returns that isn't in your bank is dropped before you ever see it. You cannot end up with
a fabricated internship on a resume you submit.

---

## What it does

**Sweeps six sources**, all public JSON, no scraping and no API keys:

| Source | What it is |
| --- | --- |
| SimplifyJobs New-Grad + Internships | Community-curated cohort lists. Highest yield by far, and needs no watchlist. |
| Greenhouse | `boards-api.greenhouse.io` job board API |
| Lever | `api.lever.co/v0/postings` |
| Ashby | `api.ashbyhq.com/posting-api/job-board` |
| SmartRecruiters | `api.smartrecruiters.com/v1/companies/{slug}/postings` |

The company watchlist ships with 282 boards, every one live-probed at build time. It
self-heals: `npm run verify -- --fix` disables dead slugs, and `npm run discover` mines the
Simplify feeds for more (it surfaces ~470 valid company/ATS pairs in total).

**Scores every role, transparently.** Not a black box — every point is attributable, and
the UI shows you the arithmetic:

```
93  Figma — Software Engineer Intern (Winter 2027)
    +25 internship
    +20 title matches "software engineer"
    +25 skills: javascript, python, go, java, distributed systems, git
    +15 location: new york
    +8  posted in last 2 weeks
```

Hard filters short-circuit to zero and never reach your feed: blocked companies and
keywords, security clearance, PhD-required, role-type mismatch, explicit no-sponsorship
(if you need it), and **roles based outside the US** if you're US-authorized — otherwise
"Remote Poland" tops your list and wastes your afternoon.

**Tracks the whole funnel.** 12 statuses from `discovered` through `offer`, star, notes,
auto-stamped `applied_at`, and an auto-ghost rule that flips anything silent for 21 days
to `ghosted` so your tracker reflects reality.

**Fills the form — actually fills it.** The Chrome extension in `extension/` opens on any
application page, matches the tab to a job in your feed, and types every field it can
identify: name, email, phone, address, school, degree, grad date, GPA, links, work
authorization, sponsorship, cover letter — and attaches your resume PDF as a real file
upload. Filled fields get a purple outline, anything it wasn't confident about gets a pink
dashed one so you can see at a glance what still needs you. It never touches a submit
button, and it deliberately leaves the demographic questions blank.

The Autofill Sheet window is still there as the fallback for the ATS nobody has adapted
yet: the same fields, click-to-copy.

---

## Your resume

Open **My Resumes** and upload the PDF. Keep more than one version — the one with grad
school and the one without — label them, and pick per application from the extension.

Two things happen with an upload, and they're deliberately separate:

- **The bytes are stored verbatim**, and that exact file is what gets attached to
  applications. An employer receives the resume you designed, not a re-render of it.
- **Parse** (optional, needs an API key) reads the PDF with Claude and fills your profile
  and bullet bank. It only fills fields you left blank — anything you typed yourself wins
  — and it merges rather than replaces, so a second resume widens the bank instead of
  overwriting it.

Tailoring then selects from that bank. It never writes a bullet that isn't in your resume.

---

## Moving to another machine

Yes — it runs anywhere with Node 24+, and nothing in it is tied to the machine it was
built on. But `data/` and `profile.json` are gitignored, so a fresh clone gets the code
and none of *you*: no profile, no resume files, no application history.

**Before you leave the old machine**, in Settings → *Move to another machine*, click
**Export backup** (or `npm run backup`). You get one JSON file with your profile, your
resume PDFs, your settings, and every application you're tracking. Put it somewhere that
isn't the old laptop.

**On the new one:**

```bash
git clone https://github.com/sarahs27/jobsweep.git
cd jobsweep
npm run init
npm run backup -- --restore ~/Downloads/jobsweep-backup-2026-09-02.json
npm run ingest      # refill the feed, ~80s
npm start
```

Or skip the CLI: `npm run init && npm start`, then Settings → **Import backup**.

Importing merges rather than replaces, and on a conflict the newer edit wins, so running
it twice is harmless and you can't clobber work you did on the other machine. The 3,000
discovered jobs deliberately aren't in the file — they're public data that a sweep
rebuilds in two minutes, and shipping them would only make the backup big and stale.

Two per-machine things the backup can't carry: your `.env` (the Anthropic key) and the
unpacked extension, which you load again from `chrome://extensions`.

---

## The extension

```
chrome://extensions → Developer mode → Load unpacked → pick jobsweep/extension
```

Leave `npm start` running; the extension talks to it on `localhost:4173`. Open a job
application, click the JobSweep icon, choose a resume version, hit **Fill this
application**, then check it over and submit it yourself.

It works by injecting `extension/fill.js`, which identifies fields from everything around
them (label, `aria-label`, placeholder, `name`, `data-qa`, `data-automation-id`, and up to
four ancestors) rather than from a per-site selector list, so an ATS it has never seen
usually still fills. Values are written through the native `value` setter so React's
controlled inputs actually notice, and the resume is attached via a synthesised
`DataTransfer` so it looks like a genuine file pick. Anything you already typed is left
alone.

The server only accepts these requests from `chrome-extension://` origins — a random
website can't read your profile out of it.

---

## The desktop

A real Win98/Y2K window manager: draggable and resizable windows, a taskbar, CRT
scanlines, a marquee ticker of your top matches, and a hit counter. All of it is
hand-written CSS and vanilla JS. No framework, no build, no image files — the leopard
wallpaper and the mascots are generated SVG.

Seven themes. `glam` (default), `bubblegum` and `cyber` are the girly Y2K layer — leopard
print, chrome and holographic gradients, purple/pink/blue — and live in `glam.css`;
`98`, `xp`, `aero` and `boring` are the classic set in `y2k.css`. The two files don't
overlap, so editing one can't break the other.

Windows: **Job Feed**, **Job detail**, **My Resumes**, **Autofill Sheet**, **Tracker**,
**Stats**, **Profile**, **Settings**, **Activity**, **About**.

---

## Architecture

```
┌─ ingest ────────────┐   ┌─ core ─────────────┐   ┌─ surfaces ──────┐
│ SimplifyJobs ×2  ✅ │   │ node:sqlite        │   │ Y2K desktop  ✅ │
│ Greenhouse       ✅ │──▶│ hash dedupe        │──▶│ autofill sheet ✅│
│ Lever            ✅ │   │ transparent score  │   │ browser ext  ⬜ │
│ Ashby            ✅ │   │ Claude tailor      │   │ PDF export   ⬜ │
│ SmartRecruiters  ✅ │   │ 12-state funnel    │   └─────────────────┘
│ Workday          ⬜ │   └────────────────────┘
└─────────────────────┘             ▲
                            Gmail API (readonly, later)
```

```
src/
  db/        schema.sql + a thin sync wrapper over node:sqlite
  ingest/    one module per source, plus normalize.ts (the shared shape)
  core/      profile.ts, score.ts, tailor.ts
  server/    api.ts (all logic) + server.ts (routing, static, scheduler)
  scripts/   init-db, ingest, discover, verify
public/      the desktop: index.html, css/y2k.css, js/wm.js, js/app.js
```

Everything is a plain synchronous SQLite call. There is no ORM, no migration tool, and no
connection pool, because at this size those are all cost and no benefit.

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Serve the desktop on :4173 and sweep on a schedule |
| `npm run dev` | Same, with `--watch` |
| `npm run init` | Apply the schema, seed the company watchlist |
| `npm run ingest` | One sweep from the CLI |
| `npm run discover` | Mine the Simplify feeds for new ATS slugs (`-- --min=N`) |
| `npm run verify` | Re-probe every watchlist slug (`-- --fix` disables dead ones) |
| `npm run backup` | Write a portable backup (`-- --restore file.json` to read one back) |
| `npm run typecheck` | `tsc --noEmit` (requires `npm install`) |

---

## Privacy

`profile.json`, `data/` and any backup file you export are gitignored. Your name, email, phone, GPA, and resume
bullets never leave your machine except in the tailoring request to the Anthropic API,
which only happens on a job you explicitly click "tailor" on, and only if you set a key.

---

## Roadmap

- PDF rendering of the tailored resume in your existing layout (today the tailored bullets
  are a list you copy; the attached PDF is your original, untouched)
- Gmail (readonly) to auto-detect confirmations and rejections and advance the funnel
- Workday adapter (it's the big remaining source and it has no clean public API)
- Deadline tracking and a "these close this week" nudge
