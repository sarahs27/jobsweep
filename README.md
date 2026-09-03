# 💿 jobsweep

A Y2K-styled desktop that sweeps public job boards into one feed, scores every role
against your profile, tailors your resume, and **autofills the application** — right up to
the submit button, which you click yourself.

**~3,000 live early-career roles in about 80 seconds, from a cold start, no signup.**

---

## Contents

1. [Quickstart](#quickstart)
2. [How it works](#how-it-works) — the five-step loop
3. [Your resume](#your-resume)
4. [The API key, and what it costs](#the-api-key-and-what-it-costs)
5. [The Chrome extension](#the-chrome-extension) — the autofill
6. [Tracking your applications](#tracking-your-applications) — what's automatic, what isn't
7. [Filtering the feed](#filtering-the-feed) — location, dates, fit
8. [Moving to another machine](#moving-to-another-machine) — and wiping the old one
9. [Troubleshooting](#troubleshooting)
10. [Reference](#reference) — env vars, scripts, layout, known gaps

---

## Quickstart

Needs **Node 24+** (tested on 26.3). No database to provision, no `npm install` to run it.

```bash
git clone https://github.com/sarahs27/jobsweep.git
cd jobsweep
npm run init      # create the SQLite db + seed the watchlist
npm run ingest    # first sweep (~80s)
npm start         # → http://localhost:4173
```

Then open **Profile** and fill it in, and **My Resumes** and upload your PDF.

> ⚠️ **Do the Profile properly before you use the autofill.** It starts as a copy of
> `profile.example.json`, and the placeholders are *live* until you overwrite them — the
> stock email is `you@gmail.com` and the stock job is "Example Corp." The extension types
> whatever is in there into real applications. The four that matter:
>
> - **email / phone / linkedin** — these go straight into every form
> - **experience + projects bullets** — the tailor only ever *selects* from this bank, so
>   whatever you write here is the ceiling on every tailored resume
> - **voiceSamples** — replace the instructional placeholder with your own writing
> - **preferredLocations** — drives both scoring and the 📍 filter
>
> [Parse](#your-resume) fills most of this off your PDF if you have an API key. By hand is
> about fifteen minutes.

Optional, for **Parse**, resume tailoring and cover letters — see
[The API key](#the-api-key-and-what-it-costs):

```bash
npm install                            # pulls @anthropic-ai/sdk
echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env
npm start                              # restart — the key is read at startup
```

Without a key everything else still works. The buttons that need one say
*"No ANTHROPIC_API_KEY set"* instead of failing.

---

## How it works

**1. Sweep.** Every ~10 minutes it pulls six public JSON feeds — SimplifyJobs New-Grad and
Internships (highest yield), Greenhouse, Lever, Ashby, SmartRecruiters — across a watchlist
of 282 company boards. No scraping, no API keys, no rate-limit games.

**2. Score.** Every role gets 0–100, and every point is attributable. The UI shows you the
arithmetic:

```
93  Figma — Software Engineer Intern (Winter 2027)
    +25 internship
    +20 title matches "software engineer"
    +25 skills: javascript, python, go, java, distributed systems, git
    +15 location: New York
    +8  posted in last 2 weeks
```

Some things are hard filters — they score 0 and never reach your feed: blocked companies
and keywords, security clearance, PhD-required, role-type mismatch, explicit
no-sponsorship, and roles based outside the US if you're US-authorized. (Otherwise "Remote
Poland" tops your list and wastes your afternoon.)

**3. Pick.** You read the feed and star what you want. This step is deliberately yours.

**4. Tailor** (needs an API key). Picks the strongest bullets from your bank for that
specific JD and drafts a short cover letter in your voice.

**5. Fill.** The Chrome extension types the whole application and attaches your resume.
You check it and click submit.

---

## Your resume

Open **My Resumes** and upload the PDF. Keep more than one version — the one with grad
school and the one without — label them, and pick per application in the extension.

Two separate things happen with an upload:

- **The bytes are stored verbatim**, and that exact file is what gets attached. An employer
  receives the resume you designed, not a re-render of it.
- **Parse** (optional, [needs a key](#the-api-key-and-what-it-costs)) reads the PDF with
  Claude and fills your profile and bullet bank. It only fills fields you left blank, and
  it merges rather than replaces, so a second resume widens the bank instead of
  overwriting it. Without a key you fill the Profile in by hand — uploading and attaching
  still work.

**The tailor selects, it never invents.** It picks and lightly rephrases bullets that are
already in your bank; any bullet the model returns that isn't in your bank is dropped
before you see it. You cannot end up with a fabricated internship on a resume you submit.

> Not built yet: re-rendering the *tailored* bullets into your own PDF layout. Today the
> tailored bullets are a list you copy, and the attached PDF is your original, untouched.

---

## The API key, and what it costs

Four features call the Anthropic API: **Parse**, the voice card, resume tailoring, and
cover letters. Nothing else does. Without a key they show *"No ANTHROPIC_API_KEY set"* and
the rest of the app is unaffected.

### Setting it up

1. Make an account at [console.anthropic.com](https://console.anthropic.com) with your
   **personal** email and card. This is a pay-as-you-go API account and is separate from a
   Claude.ai subscription — a Pro or Max plan gives you **no** API credit.
2. Load **$5** and set a monthly spend limit under Settings → Limits. That's a hard stop.
3. API keys → create one. Copy it — it's shown once.
4. In the jobsweep folder: `echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env`
5. Restart the server. The key is read at process start (`npm start` loads `.env` via
   `--env-file-if-exists`), so a running server won't pick it up.

### What it costs

Everything else in jobsweep is free — the job feeds are public JSON with no keys, the
database is a file on your disk, and it runs on your own machine. There is nothing to host
and no subscription.

The API is billed per token. At `claude-opus-5` rates ($5 per million in, $25 per million
out):

| Action | How often | Rough cost |
| --- | --- | --- |
| **Parse** a resume PDF | once per resume version | ~5¢ |
| Voice card | once | ~2¢ |
| Tailor a resume for a job | per job you pick | ~3¢ |
| Cover letter | per job you pick | ~1.5¢ |

**≈8¢ to set up, then ≈4–5¢ per application. Two hundred applications is about $9–10**,
spread over months.

Estimates, but they can't run away. Every call is capped in `src/core/tailor.ts`: job
descriptions are truncated before sending (6000 chars for tailoring, 4000 for a cover
letter) and output is capped per call. There is no loop, no retry storm, and no background
usage — it spends only when you click a button.

To cut it further, change `MODEL` at the top of `src/core/tailor.ts` to a Sonnet model.
Several times cheaper, and plenty for "pick the six best bullets from this list."

### One key, any number of machines

The key belongs to your account, not to a computer. The same string works anywhere you
paste it into a `.env`.

**Create a separate key per machine** and label them. Then you can revoke one without
breaking the other — which matters if a machine stops being yours. `.env` is gitignored,
but it's still a plaintext file on that disk, so **revoke that machine's key before you
hand it over.**

---

## The Chrome extension

This is the autofill. Load it once:

1. Go to `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. **Load unpacked** → pick the `jobsweep/extension` folder
4. Pin the 🦋 icon to your toolbar

Then, with `npm start` running:

1. Open a job application page (the extension talks to your local server on `:4173`)
2. Click the 🦋 icon — it matches the tab to a job in your feed
3. Choose which resume version to attach
4. Hit **Fill this application**
5. Read it over, fix anything it flagged, and **submit it yourself**
6. Click **Mark applied** in the popup so the tracker knows

**What the colours mean:** a purple outline is a field it filled confidently. A pink dashed
outline is a guess — check those. Anything you'd already typed is left alone, and the
demographic/EEO questions are deliberately left blank.

**Why it works on boards nobody has adapted:** it identifies fields from everything around
them (label, `aria-label`, placeholder, `name`, `data-qa`, `data-automation-id`, and up to
four ancestors) rather than from a per-site selector list. Values are written through the
native `value` setter so React's controlled inputs actually notice, and the resume is
attached via a synthesised `DataTransfer` so it looks like a genuine file pick.

**Privacy:** the server only answers extension requests from `chrome-extension://` origins,
so a random website can't read your profile out of it.

If an ATS defeats it, the **Autofill Sheet** window is the fallback: the same fields,
click-to-copy.

---

## Tracking your applications

Every job carries one status. Twelve of them, from `discovered` to `offer`.

**What moves automatically:**

| Trigger | Status becomes |
| --- | --- |
| A sweep finds the job | `discovered` |
| You tailor a resume or cover letter for it | `tailored` |
| The extension fills the form | `ready_to_apply` |
| You click **Mark applied** in the extension | `applied`, and `applied_at` is stamped |
| 21 days of silence after applying | `ghosted` |

**What doesn't:** everything after you hit submit. When a company emails you an OA, an
interview invite, or a rejection, **you set the status yourself** — in the job detail
window or the Tracker.

That's the honest state of it: there is no email integration yet, so jobsweep cannot see
your inbox and cannot know a company replied. It tracks what you tell it plus what it did
itself. Gmail (readonly) to auto-advance the funnel is the top roadmap item.

The 21-day auto-ghost exists so the tracker reflects reality without you maintaining it —
otherwise `applied` slowly becomes a pile of 200 rows that means nothing. **Stats.exe**
reads response rate off these statuses, so it's only as accurate as you keep them.

---

## Filtering the feed

The toolbar across the top of **Job Feed**:

| Control | What it does |
| --- | --- |
| search | title, company or location substring |
| 📍 location | comma-separated; suggestions come from your profile |
| date range | defaults to **past 3 months** |
| Inbox / All / … | filter by status |
| role | intern / new grad |
| sort | best fit, newest found, recently posted, company |
| ★ / 🌐 | starred only / remote only |

**On old postings.** Boards report when a req was first *opened*, and some companies leave
an evergreen one open for years — a real Palantir listing in this feed dates to 2020. They
aren't bugs and they aren't always dead, but they shouldn't crowd the top. Two things
handle it: the feed defaults to the past 3 months, and the score penalises age steeply
(−10 past 90 days, −30 past a year, −45 past two). Widen the date range to "Any age" if
you want to see them.

**On location.** Your profile's locations normally only *add points* (+15), which is why a
great San Francisco role can still out-rank a good New York one. Two ways to tighten it:

- **Per search:** type in the 📍 box. `NYC`, `New York City` and `New York` all find the
  same jobs — aliases are built in for the major metros.
- **Permanently:** tick **Locations only** in Profile → Preferences. Anything outside your
  list is then hidden entirely. Re-score afterwards to apply it to jobs already in the db.

Either way, a role posted in **several** cities counts if **any** of them is yours — a
"San Francisco • New York" listing still shows under New York. You only lose the ones that
are SF-and-nowhere-else.

---

## Moving to another machine

Yes, it runs anywhere with Node 24+. But `data/` and `profile.json` are gitignored, so a
fresh clone gets the code and none of *you*.

**Before you leave the old machine:** Settings → *Move to another machine* → **Export
backup** (or `npm run backup`). One JSON file with your profile, your resume PDFs, your
settings, and every application you're tracking. Put it somewhere that isn't that laptop.

### Starting fresh instead

You don't actually need the backup. Nothing in it is irreplaceable — your resume PDF you
already have, your settings are cosmetic, and a re-typed profile takes about fifteen
minutes. If moving a file off the old machine is awkward, just don't: clone, `npm run
init`, `npm start`, then fill in Profile and re-upload your resume. You lose only the
statuses of jobs you'd already applied to.

The repo is the part that has to survive, and it's already on GitHub.

### With a backup

```bash
git clone https://github.com/sarahs27/jobsweep.git
cd jobsweep
npm run init
npm run backup -- --restore ~/Downloads/jobsweep-backup-2026-09-02.json
npm run ingest      # refill the feed, ~80s
npm start
```

Or skip the CLI: `npm run init && npm start`, then Settings → **Import backup**.

Importing merges and the newer edit wins, so running it twice is harmless and you can't
clobber work you did on the other machine. The 3,000 discovered jobs deliberately aren't in
the file — public data that a sweep rebuilds in two minutes.

**Three things per machine the backup can't carry:**

- **Your `.env`.** Deliberate — you don't want a live API key inside a JSON file you email
  yourself. Write it again on the new machine; see
  [The API key](#the-api-key-and-what-it-costs).
- **The unpacked extension.** Reload it from `chrome://extensions`.
- **Your git SSH key**, if you cloned that way. Clone over **HTTPS** if you don't have one
  on the new machine.

### Wiping the old machine

If the machine stops being yours — a returned work laptop — your personal data is in three
places outside the repo's git history. Delete them:

```bash
rm -rf ~/jobsweep/data          # the db: your resume PDFs, tracker, every job
rm -f  ~/jobsweep/profile.json  # name, email, phone, GPA, bullets
rm -f  ~/jobsweep/.env          # the API key
rm -f  ~/jobsweep-backup-*.json ~/Desktop/jobsweep-backup-*.json
```

Then **revoke that machine's API key** at
[console.anthropic.com](https://console.anthropic.com) → API Keys. Deleting `.env` removes
the file, not the key's ability to spend your money.

None of this touches GitHub — `data/`, `profile.json` and `.env` were never committed.

---

## Troubleshooting

**"No ANTHROPIC_API_KEY set"** on Parse, Tailor, Cover letter or Distil voice card.
Expected without a key — see [The API key](#the-api-key-and-what-it-costs). If you *have*
written `.env`, you almost certainly didn't restart the server: the key is read once at
process start.

**The extension says "Can't reach JobSweep at localhost:4173."** The server isn't running.
`npm start` in the jobsweep folder, then reopen the popup.

**The extension popup opens but Fill does nothing on this site.** `extension/manifest.json`
lists `host_permissions` for twelve ATS domains (Greenhouse, Lever, Ashby, SmartRecruiters,
Workday, iCIMS, Jobvite, BambooHR, Breezy, Workable, Rippling). Chrome will not let it
touch a domain that isn't on that list. Add the domain to the array, then hit ↻ on the
extension card at `chrome://extensions`. The **Autofill Sheet** window is the fallback —
same fields, click-to-copy.

**Something's wrong with the filled values** — wrong email, "Example Corp." Your Profile is
still on the [seeded placeholders](#quickstart). That's the fix, not the extension.

**`EADDRINUSE` on startup.** Something else has 4173. `PORT=4174 npm start` — but then the
extension can't find it, so also change the two `localhost:4173` references in
`extension/popup.js` and `extension/manifest.json`.

**Errors about `node:sqlite`, or a syntax error in a `.ts` file on startup.** Your Node is
too old. `node -v` must be 24 or higher; this was built on 26.3.

**The feed looks empty or too small.** It defaults to the past 3 months and hides anything
below your minimum fit score. Set the date range to "Any age," clear the 📍 box, and check
**Locations only** isn't on in Profile.

**Scores look stale after editing your Profile.** Changing your profile does not re-score
jobs already in the database. Profile → **Re-score** (`#pRescore`) does, and reports how
many changed.

**A sweep found nothing new.** Normal. Roles post a few times an hour and the same feeds
are polled every ~10 minutes. Check **Activity** for the last run and any source errors.

---

## Reference

### Environment variables

| Variable | Default | What it does |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | unset | Enables Parse, tailoring, cover letters, voice card |
| `PORT` | `4173` | Server port |
| `JOBSWEEP_DB` | `data/jobsweep.db` | Database file — point it elsewhere to test against a scratch db |

All three are read from `.env` at startup.

### Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Serve the desktop on :4173 and sweep on a schedule |
| `npm run dev` | Same, with `--watch` |
| `npm run init` | Apply the schema, seed the company watchlist |
| `npm run ingest` | One sweep from the CLI |
| `npm run backup` | Write a portable backup (`-- --restore file.json` to read one back) |
| `npm run discover` | Mine the Simplify feeds for new ATS slugs (`-- --min=N`) |
| `npm run verify` | Re-probe every watchlist slug (`-- --fix` disables dead ones) |
| `npm run typecheck` | `tsc --noEmit` (requires `npm install`) |

### Layout

```
src/
  db/        schema.sql + a thin sync wrapper over node:sqlite
  ingest/    one module per source, plus normalize.ts (the shared shape)
  core/      profile, score, tailor, resume, backup
  server/    api.ts (all logic) + server.ts (routing, static, scheduler)
  scripts/   init-db, ingest, discover, verify, backup
public/      the desktop: index.html, css/, js/
extension/   the Chrome MV3 autofill extension
```

Windows: **Job Feed**, **Job detail**, **My Resumes**, **Autofill Sheet**, **Tracker**,
**Stats**, **Profile**, **Settings**, **Activity**, **About**.

Seven themes. `glam` (default), `bubblegum` and `cyber` are the girly Y2K layer — leopard
print, chrome and holographic gradients, purple/pink/blue — and live in `glam.css`; `98`,
`xp`, `aero` and `boring` are the classic set in `y2k.css`. The two files don't overlap, so
editing one can't break the other. No framework, no build, no image files: the leopard
wallpaper and the mascots are generated SVG.

### Why there's nothing to install

Node 24+ ships three things this leans on: **`node:sqlite`** (a built-in database — no
Postgres, no account, no connection string), **native TypeScript type-stripping** (`.ts`
files run directly, no build step), and **built-in `fetch`**. The only dependency in the
project is the Anthropic SDK, and it's an `optionalDependency` the core app degrades
cleanly without.

> One consequence: because Node strips types rather than compiling, relative imports use
> real `.ts` specifiers (`from "../db/db.ts"`), and TS syntax that *isn't* erasable —
> parameter properties, `enum`, `namespace` — will not run. `tsconfig.json` sets
> `erasableSyntaxOnly` so `npm run typecheck` catches that.

### Two decisions to leave alone

1. **Autofill, never auto-submit.** LinkedIn/Indeed/Workday ToS prohibit automated
   submission and detection gets accounts banned. The tool does 100% of the work up to the
   submit button. Safer, and a better interview story than a bot that silently fires off
   200 half-wrong applications.
2. **Sweep every ~10 minutes, not every few seconds.** Jobs post a few times an *hour*.
   Sub-minute polling just earns a rate-limit ban. The interval is a slider in Settings
   (floor: 5 min) and the running server re-reads it every tick — no restart.

### Privacy

`profile.json`, `data/` and any exported backup are gitignored. Your name, email, phone,
GPA and resume bullets never leave your machine except in a tailoring request to the
Anthropic API — which happens only on a job you explicitly click "tailor" on, and only if
you set a key.

### Known gaps

Honest state of things, so nothing surprises you later:

- **The extension has never been run against a live ATS application.** The field-matching
  logic is written and the fallbacks are in place, but it has not been proven on a real
  Greenhouse or Workday form. Expect to fix something the first time. Start on a job you
  don't care much about.
- **Responses are manual.** No email integration, so jobsweep cannot know a company
  replied — see [Tracking](#tracking-your-applications).
- **The tailored resume is a list of bullets, not a PDF.** The attached file is always your
  original.

### Roadmap

- Gmail (readonly) to auto-detect confirmations and rejections and advance the funnel
- PDF rendering of the tailored resume in your existing layout
- Workday adapter (the big remaining source; no clean public API)
- Deadline tracking and a "these close this week" nudge
