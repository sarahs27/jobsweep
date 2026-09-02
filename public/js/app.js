import { open, closeWin, getBody, isOpen, focusWin, toast, api, esc } from "./wm.js";
import { girl, mountDecor } from "./girls.js";

const S = { jobs: [], sel: null, stats: null, settings: {}, statuses: [] };

const fitClass = (n) => (n >= 70 ? "hi" : n >= 45 ? "md" : "lo");
/**
 * SQLite writes bare "2026-09-02 19:52:46" (UTC, no marker); the boards send
 * proper ISO with an offset. Blindly appending "Z" to the latter produced
 * "…+00:00Z", an invalid date, and every row read "NaNd ago".
 */
const toDate = (iso) => {
  const s = iso.replace(" ", "T");
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : s + "Z");
};

const ago = (iso) => {
  if (!iso) return "—";
  const t = toDate(iso).getTime();
  if (!Number.isFinite(t)) return "—";
  const d = (Date.now() - t) / 1000;
  if (d < 90) return "just now";
  if (d < 5400) return `${Math.round(d / 60)}m ago`;
  if (d < 172800) return `${Math.round(d / 3600)}h ago`;
  const days = Math.round(d / 86400);
  // "1889d ago" is a number you have to stop and divide. Past two months, say it
  // in months and years — a posting that old is a fact about the job, not a detail.
  if (days < 60) return `${days}d ago`;
  if (days < 365) return `${Math.round(days / 30)}mo ago`;
  const y = days / 365;
  return `${y < 10 ? y.toFixed(1).replace(/\.0$/, "") : Math.round(y)}y ago`;
};

// ============================================================ desktop icons
const ICONS = [
  { id: "feed", icon: "📡", label: "Job Feed", open: openFeed },
  { id: "tracker", icon: "🗂️", label: "Tracker", open: openTracker },
  { id: "resumes", icon: "📎", label: "My Resumes", open: openResumes },
  { id: "stats", icon: "📊", label: "Stats.exe", open: openStats },
  { id: "profile", icon: "👤", label: "Profile", open: openProfile },
  { id: "settings", icon: "⚙️", label: "Settings", open: openSettings },
  { id: "activity", icon: "📟", label: "Activity", open: openActivity },
  { id: "about", icon: "💿", label: "About", open: openAbout },
];

function buildIcons() {
  const box = document.getElementById("icons");
  box.innerHTML = "";
  for (const i of ICONS) {
    const b = document.createElement("button");
    b.className = "dicon";
    b.innerHTML = `<span class="g">${i.icon}</span>${esc(i.label)}`;
    // Single click, because this is a web page and nobody double-clicks one.
    // (The old handler was dblclick-only, so the icons did nothing at all.)
    b.onclick = () => i.open();
    b.ondblclick = (e) => e.preventDefault();
    box.appendChild(b);
  }
}

document.getElementById("start").onclick = () => {
  const items = ICONS.map((i) => `<button class="btn" data-o="${i.id}" style="text-align:left">${i.icon} ${esc(i.label)}</button>`).join("");
  open({
    id: "start-menu", title: "Programs", icon: "🪟", w: 240, h: 300,
    x: 8, y: innerHeight - 340,
    render: (b) => {
      b.innerHTML = `<div style="display:flex;flex-direction:column;gap:4px">${items}</div>`;
      b.querySelectorAll("[data-o]").forEach((el) => {
        el.onclick = () => { ICONS.find((i) => i.id === el.dataset.o).open(); closeWin("start-menu"); };
      });
    },
  });
};

// ============================================================ job feed
// maxAge defaults to 90 days: boards report when a req first *opened*, and some
// companies leave one open for years, so an unfiltered feed is mostly fossils.
const FILTERS = {
  status: "inbox", q: "", loc: "", role: "all", sort: "fit",
  minFit: 0, starred: 0, remote: 0, maxAge: 90,
};

function openFeed() {
  open({
    id: "feed", title: "Job Feed", icon: "📡", w: 700, h: 560, x: 130, y: 44,
    render: async (b) => {
      // Your profile's locations become the one-click suggestions here.
      const places = (S.profile ??= await api("/profile").catch(() => null))
        ?.preferredLocations ?? [];
      b.innerHTML = `
        <div class="toolbar">
          <input type="text" id="fq" placeholder="search title / company…">
          <input type="text" id="floc" list="locOpts" placeholder="📍 location…"
                 style="width:130px" value="${esc(FILTERS.loc)}">
          <datalist id="locOpts">
            ${[...places, "Remote"].map((l) => `<option value="${esc(l)}">`).join("")}
          </datalist>
          <select id="fage">
            ${Object.entries({ 14: "Past 2 weeks", 30: "Past month", 90: "Past 3 months",
                               365: "Past year", 0: "Any age" })
              .map(([v, label]) =>
                `<option value="${v}"${Number(v) === FILTERS.maxAge ? " selected" : ""}>${label}</option>`)
              .join("")}
          </select>
          <select id="fstatus">
            <option value="inbox">Inbox</option>
            <option value="all">All</option>
            <option value="active">Active apps</option>
            <option value="ready_to_apply">Ready</option>
            <option value="applied">Applied</option>
            <option value="interview">Interview</option>
            <option value="rejected">Rejected</option>
          </select>
          <select id="frole">
            <option value="all">Any role</option>
            <option value="intern">Intern</option>
            <option value="new_grad">New grad</option>
          </select>
          <select id="fsort">
            <option value="fit">Best fit</option>
            <option value="new">Newest found</option>
            <option value="posted">Recently posted</option>
            <option value="company">Company</option>
          </select>
          <label style="display:flex;gap:3px;align-items:center;margin:0;font-weight:400">
            <input type="checkbox" id="fstar"> ★</label>
          <label style="display:flex;gap:3px;align-items:center;margin:0;font-weight:400">
            <input type="checkbox" id="frem"> 🌐</label>
          <button id="sweepBtn" class="go">⟳ SWEEP</button>
        </div>
        <div id="sweepBar"></div>
        <div id="joblist" class="joblist"><div class="loading">▓▒░ loading…</div></div>`;

      const bind = (sel, key, ev = "change", get = (e) => e.target.value) => {
        b.querySelector(sel).addEventListener(ev, (e) => { FILTERS[key] = get(e); loadJobs(); });
      };
      bind("#fstatus", "status"); bind("#frole", "role"); bind("#fsort", "sort");
      bind("#fage", "maxAge", "change", (e) => Number(e.target.value));
      bind("#fstar", "starred", "change", (e) => (e.target.checked ? 1 : 0));
      bind("#frem", "remote", "change", (e) => (e.target.checked ? 1 : 0));

      const debounce = (sel, key) => {
        let t;
        b.querySelector(sel).addEventListener("input", (e) => {
          clearTimeout(t);
          t = setTimeout(() => { FILTERS[key] = e.target.value; loadJobs(); }, 220);
        });
      };
      debounce("#fq", "q");
      debounce("#floc", "loc");
      b.querySelector("#sweepBtn").onclick = sweep;
      loadJobs();
    },
  });
}

async function loadJobs() {
  const box = getBody("feed")?.querySelector("#joblist");
  if (!box) return;
  const p = new URLSearchParams(
    Object.entries(FILTERS).filter(([, v]) => v !== "" && v !== 0));
  try {
    const r = await api(`/jobs?${p}`);
    S.jobs = r.jobs;
    S.total = r.total;
    S.truncated = r.truncated;
    renderJobs();
  } catch (e) {
    box.innerHTML = `<div class="empty">✘ ${esc(e.message)}</div>`;
  }
}

function renderJobs() {
  const box = getBody("feed")?.querySelector("#joblist");
  if (!box) return;
  if (!S.jobs.length) {
    box.innerHTML = `<div class="empty">${girl("search", "md")}
      No jobs match. Widen the date range, clear the location,
      switch to <b>All</b>, or hit <b>SWEEP</b>.</div>`;
    return;
  }
  box.innerHTML = S.jobs.map((j) => {
    const fresh = j.discovered_at && (Date.now() - toDate(j.discovered_at)) < 864e5;
    return `
    <div class="jobrow${S.sel === j.id ? " sel" : ""}" data-id="${j.id}">
      <div class="fit ${fitClass(j.fit_score)}">${j.fit_score}</div>
      <div style="min-width:0">
        <div class="ti"><span class="co">${esc(j.company)}</span> — ${esc(j.title)}</div>
        <div class="sub">${esc(j.location || "location n/a")} · ${esc(j.source)} · ${ago(j.posted_at || j.discovered_at)}</div>
      </div>
      <div style="text-align:right;white-space:nowrap">
        ${j.starred ? `<span class="pill star">★</span>` : ""}
        ${fresh ? `<span class="pill new">new</span>` : ""}
        ${j.remote ? `<span class="pill remote">remote</span>` : ""}
        ${j.role_type === "intern" ? `<span class="pill intern">intern</span>` : ""}
        ${j.role_type === "new_grad" ? `<span class="pill newgrad">new grad</span>` : ""}
        ${j.status !== "discovered" ? `<span class="pill s-${j.status}">${esc(j.status)}</span>` : ""}
      </div>
    </div>`;
  }).join("") + `<div class="listfoot">showing ${S.jobs.length} of ${S.total}${
    S.truncated ? ` · raise the limit or narrow your filters to see the rest` : ""}</div>`;
  box.querySelectorAll(".jobrow").forEach((r) => {
    r.onclick = () => { S.sel = Number(r.dataset.id); renderJobs(); openDetail(S.sel); };
  });
}

// ============================================================ detail
async function openDetail(id) {
  open({
    id: "detail", title: "Job", icon: "📄", w: 620, h: 560, x: 300, y: 80,
    render: (b) => { b.innerHTML = `<div class="loading">▓▒░ loading…</div>`; },
  });
  focusWin("detail");
  const b = getBody("detail");
  try {
    const j = await api(`/jobs/${id}/hydrate`, { method: "POST" });
    renderDetail(b, j);
  } catch (e) {
    b.innerHTML = `<div class="empty">✘ ${esc(e.message)}</div>`;
  }
}

function renderDetail(b, j) {
  const statusOpts = S.statuses.map((s) =>
    `<option value="${s}"${s === j.status ? " selected" : ""}>${s}</option>`).join("");
  b.innerHTML = `
    <div class="detail">
      <h2>${esc(j.title)}</h2>
      <div class="meta">
        <b>${esc(j.company)}</b> · ${esc(j.location || "location n/a")} ·
        <span class="muted">${esc(j.ats)}/${esc(j.source)}</span>
        ${j.remote ? `<span class="pill remote">remote</span>` : ""}
        ${j.sponsorship ? `<span class="pill">${esc(j.sponsorship)}</span>` : ""}
      </div>

      <div class="row">
        <div class="fit ${fitClass(j.fit_score)}" style="min-width:46px">${j.fit_score}</div>
        <select id="dstatus">${statusOpts}</select>
        <button id="dstar">${j.starred ? "★ Starred" : "☆ Star"}</button>
        <a class="btn" href="${esc(j.url)}" target="_blank" rel="noopener">↗ Open posting</a>
      </div>

      <fieldset><legend>Why this score</legend>
        <ul class="reasons">${(j.fit_reasons || []).map((r) =>
          `<li class="${r.startsWith("-") ? "neg" : ""}">${esc(r)}</li>`).join("") || "<li>—</li>"}</ul>
      </fieldset>

      <div class="actions">
        <button id="btnResume" class="primary">📄 Tailor resume</button>
        <button id="btnCover" class="primary">✉️ Cover letter</button>
        <button id="btnFill">📋 Autofill sheet</button>
      </div>
      <div id="aiOut"></div>

      <label>Notes</label>
      <textarea id="dnotes" rows="3" placeholder="recruiter name, referral, deadline…">${esc(j.notes || "")}</textarea>
      <div class="row"><button id="dsave">Save notes</button>
        <span class="muted right">found ${ago(j.discovered_at)}</span></div>

      <div class="hr"></div>
      <label>Description</label>
      <div class="desc">${esc(j.description || "(no description — open the posting)")}</div>
    </div>`;

  b.querySelector("#dstatus").onchange = async (e) => {
    await api(`/jobs/${j.id}/status`, { method: "POST", body: { status: e.target.value } });
    toast("Status updated", `${j.company} → ${e.target.value}`, "ok");
    loadJobs(); refreshStats();
  };
  b.querySelector("#dstar").onclick = async () => {
    const u = await api(`/jobs/${j.id}/star`, { method: "POST", body: { starred: !j.starred } });
    renderDetail(b, u); loadJobs();
  };
  b.querySelector("#dsave").onclick = async () => {
    await api(`/jobs/${j.id}/notes`, { method: "POST", body: { notes: b.querySelector("#dnotes").value } });
    toast("Notes saved", "", "ok");
  };
  b.querySelector("#btnResume").onclick = () => runTailor(j, "resume", b);
  b.querySelector("#btnCover").onclick = () => runTailor(j, "cover", b);
  b.querySelector("#btnFill").onclick = () => openAutofill(j.id);

  if (j.resume_json || j.cover_letter) showAI(b, j.resume_json, j.cover_letter);
}

async function runTailor(j, what, b) {
  const out = b.querySelector("#aiOut");
  out.innerHTML = `<div class="progress"><div class="b"></div></div>
    <div class="muted" style="margin-top:4px">Claude is working… (~10–20s)</div>`;
  try {
    const r = await api(`/jobs/${j.id}/tailor`, { method: "POST", body: { what } });
    showAI(b, r.resume ?? j.resume_json, r.cover ?? j.cover_letter);
    toast("Done", what === "resume" ? "Resume tailored" : "Cover letter written", "ok");
    loadJobs();
  } catch (e) {
    out.innerHTML = `<fieldset><legend>⚠ AI unavailable</legend>${esc(e.message)}</fieldset>`;
  }
}

function showAI(b, resume, cover) {
  const out = b.querySelector("#aiOut");
  out.innerHTML = `
    ${resume ? `<fieldset><legend>Tailored resume — ${resume.selected.length} bullets</legend>
      <div class="muted" style="margin-bottom:5px">${esc(resume.summary || "")}</div>
      <ol style="margin:0;padding-left:18px">${resume.selected.map((s) =>
        `<li style="margin-bottom:3px">${esc(s.text)}<br><span class="muted">↳ ${esc(s.reason)}</span></li>`).join("")}</ol>
      <div class="muted" style="margin-top:5px">${resume.omitted} bullets held back.</div>
      <button id="cpR" style="margin-top:6px">📋 Copy bullets</button></fieldset>` : ""}
    ${cover ? `<fieldset><legend>Cover letter</legend>
      <textarea id="cov" rows="7">${esc(cover)}</textarea>
      <button id="cpC" style="margin-top:4px">📋 Copy</button></fieldset>` : ""}`;
  out.querySelector("#cpR")?.addEventListener("click", () =>
    copy(resume.selected.map((s) => "• " + s.text).join("\n"), "Bullets copied"));
  out.querySelector("#cpC")?.addEventListener("click", () =>
    copy(out.querySelector("#cov").value, "Cover letter copied"));
}

function copy(text, msg) {
  navigator.clipboard.writeText(text).then(
    () => toast(msg, "", "ok"),
    () => toast("Copy failed", "Select and copy manually", "err"));
}

// ============================================================ autofill sheet
async function openAutofill(id) {
  open({
    id: "autofill", title: "Autofill Sheet", icon: "📋", w: 480, h: 520,
    render: (b) => { b.innerHTML = `<div class="loading">▓▒░</div>`; },
  });
  const b = getBody("autofill");
  try {
    const d = await api(`/jobs/${id}/autofill`);
    b.innerHTML = `
      <div class="muted" style="margin-bottom:6px">
        ${esc(d.job.company)} — ${esc(d.job.title)}<br>
        Click any value to copy it, then paste into the application form.
      </div>
      <table>${Object.entries(d.fields).map(([k, v]) => `
        <tr><th style="width:150px">${esc(k)}</th>
        <td><button class="btn" style="width:100%;text-align:left" data-v="${esc(v)}">${
          esc(String(v).slice(0, 90) || "—")}</button></td></tr>`).join("")}</table>
      <div class="hr"></div>
      <a class="btn" href="${esc(d.job.url)}" target="_blank" rel="noopener">↗ Open the application</a>`;
    b.querySelectorAll("[data-v]").forEach((el) =>
      el.addEventListener("click", () => copy(el.dataset.v, "Copied")));
  } catch (e) {
    b.innerHTML = `<div class="empty">✘ ${esc(e.message)}</div>`;
  }
}

// ============================================================ my resumes
//
// This is where your resume goes in. The PDF you upload is stored byte-for-byte
// and is what the extension attaches to applications — an employer gets the
// resume you actually designed, not our re-render of it. Parsing is separate:
// it reads the PDF into your profile and bullet bank so tailoring has material.

function openResumes() {
  open({
    id: "resumes", title: "My Resumes", icon: "📎", w: 560, h: 520,
    render: renderResumes,
  });
}

async function renderResumes(b) {
  b.innerHTML = `<div class="loading">${girl("search", "md")}▓▒░ loading…</div>`;
  let list = [];
  try { list = await api("/resumes"); } catch (e) {
    b.innerHTML = `<div class="empty">✘ ${esc(e.message)}</div>`; return;
  }

  b.innerHTML = `
    <fieldset><legend>Upload a version</legend>
      <div class="row">
        <input type="text" id="rLabel" placeholder="e.g. With grad school" style="flex:1">
        <input type="file" id="rFile" accept=".pdf,.txt,application/pdf,text/plain">
      </div>
      <div class="row" style="margin-top:6px">
        <button id="rUp" class="primary">⬆ Upload</button>
        <span class="muted">PDF or plain text, up to 8 MB.</span>
      </div>
      <div class="muted" style="margin-top:5px">
        Keep both of yours here — the one with grad school and the one without —
        and pick per application in the browser extension.</div>
    </fieldset>

    ${list.length ? `<table>
      <tr><th>Default</th><th>Version</th><th>File</th><th>Parsed</th><th></th></tr>
      ${list.map((r) => `<tr>
        <td><input type="radio" name="rdef" data-def="${r.id}" ${r.is_default ? "checked" : ""}></td>
        <td><b>${esc(r.label)}</b></td>
        <td><a href="/api/resumes/${r.id}/file" target="_blank" rel="noopener">${esc(r.filename)}</a></td>
        <td>${r.parsed ? `<span class="pill">yes</span>` : `<span class="muted">no</span>`}</td>
        <td style="white-space:nowrap">
          <button data-parse="${r.id}">✨ Parse</button>
          <button data-del="${r.id}">✕</button></td>
      </tr>`).join("")}
    </table>` : `<div class="empty">${girl("search", "md")}
      No resume yet. Upload one above and JobSweep can fill it into applications for you.</div>`}

    <div id="rOut"></div>
    <div class="hr"></div>
    <div class="muted">
      <b>Parse</b> reads the PDF with Claude and fills any blank profile fields plus your
      bullet bank. It never overwrites something you typed yourself, and it never
      invents a bullet that isn't in the document.</div>`;

  b.querySelector("#rUp").onclick = async () => {
    const label = b.querySelector("#rLabel").value.trim();
    const file = b.querySelector("#rFile").files[0];
    if (!label) return toast("Name it first", "e.g. “With grad school”", "err");
    if (!file) return toast("Pick a file", "", "err");
    try {
      const data = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result).split(",")[1]);
        fr.onerror = () => rej(new Error("couldn't read that file"));
        fr.readAsDataURL(file);
      });
      await api("/resumes", { method: "POST", body: { label, filename: file.name, data } });
      toast("Resume saved", label, "ok");
      renderResumes(b);
    } catch (e) { toast("Upload failed", e.message, "err"); }
  };

  b.querySelectorAll("[data-def]").forEach((el) => el.addEventListener("change", async () => {
    await api(`/resumes/${el.dataset.def}/default`, { method: "POST" });
    toast("Default set", "", "ok");
  }));

  b.querySelectorAll("[data-del]").forEach((el) => el.addEventListener("click", async () => {
    await api(`/resumes/${el.dataset.del}`, { method: "DELETE" });
    renderResumes(b);
  }));

  b.querySelectorAll("[data-parse]").forEach((el) => el.addEventListener("click", async () => {
    const out = b.querySelector("#rOut");
    out.innerHTML = `<div class="progress"><div class="b"></div></div>
      <div class="muted" style="margin-top:4px">${girl("work", "sm")}Reading your resume… (~20–40s)</div>`;
    try {
      const r = await api(`/resumes/${el.dataset.parse}/parse`, { method: "POST" });
      const p = r.parsed ?? {};
      const bullets = [...(p.experience ?? []), ...(p.projects ?? [])]
        .reduce((n, x) => n + (x.bullets?.length ?? 0), 0);
      out.innerHTML = `<fieldset><legend>Parsed</legend>
        Found ${(p.experience ?? []).length} roles, ${(p.projects ?? []).length} projects,
        ${bullets} bullets and ${(p.skills ?? []).length} skills.
        Blank profile fields have been filled — open <b>Profile</b> to check them.</fieldset>`;
      toast("Resume parsed", `${bullets} bullets added to your bank`, "ok");
      renderResumes(b);
    } catch (e) {
      out.innerHTML = `<fieldset><legend>⚠ Couldn't parse</legend>${esc(e.message)}</fieldset>`;
    }
  }));
}

// ============================================================ tracker
function openTracker() {
  open({
    id: "tracker", title: "Application Tracker", icon: "🗂️", w: 720, h: 480,
    render: async (b) => {
      b.innerHTML = `<div class="loading">▓▒░</div>`;
      const active = (await api(`/jobs?status=tracked&limit=500&sort=new`)).jobs;
      if (!active.length) {
        b.innerHTML = `<div class="empty">${girl("win", "md")}
          Nothing tracked yet. Open a job and move it to <b>ready_to_apply</b> or <b>applied</b>.</div>`;
        return;
      }
      const order = ["ready_to_apply", "applied", "confirmed", "oa", "interview", "offer", "rejected", "ghosted", "tailored"];
      active.sort((a, c) => order.indexOf(a.status) - order.indexOf(c.status));
      b.innerHTML = `<table>
        <tr><th>Status</th><th>Company</th><th>Role</th><th>Fit</th><th>Updated</th></tr>
        ${active.map((r) => `<tr data-id="${r.id}" style="cursor:pointer">
          <td><span class="pill s-${r.status}">${esc(r.status)}</span></td>
          <td><b>${esc(r.company)}</b></td>
          <td>${esc(r.title)}</td>
          <td>${r.fit_score}</td>
          <td class="muted">${ago(r.applied_at || r.discovered_at)}</td></tr>`).join("")}
      </table>`;
      b.querySelectorAll("tr[data-id]").forEach((tr) =>
        tr.addEventListener("click", () => openDetail(Number(tr.dataset.id))));
    },
  });
}

// ============================================================ stats
function openStats() {
  open({
    id: "stats", title: "Stats.exe", icon: "📊", w: 520, h: 520,
    render: (b) => { b.innerHTML = `<div class="loading">▓▒░</div>`; renderStats(); },
  });
  refreshStats();
}

async function refreshStats() {
  try { S.stats = await api("/stats"); } catch { return; }
  document.getElementById("trayCount").textContent = S.stats.total;
  document.getElementById("sweepDot").classList.toggle("on", S.stats.ingesting);
  renderStats();
}

function renderStats() {
  const b = getBody("stats");
  if (!b || !S.stats) return;
  const s = S.stats;
  const maxSrc = Math.max(1, ...s.bySource.map((r) => r.n));
  const counter = String(s.applied).padStart(5, "0").split("")
    .map((d) => `<span>${d}</span>`).join("");

  b.innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="n">${s.total}</div><div class="l">jobs found</div></div>
      <div class="tile"><div class="n">${s.applied}</div><div class="l">applied</div></div>
      <div class="tile"><div class="n">${s.interviews}</div><div class="l">interviews</div></div>
      <div class="tile"><div class="n">${s.responseRate}%</div><div class="l">response rate</div></div>
    </div>

    <fieldset><legend>Applications sent</legend>
      <div class="counter">${counter}</div></fieldset>

    <fieldset><legend>Where they came from</legend>
      ${s.bySource.map((r) => `<div class="bar">
        <span>${esc(r.source || "?")}</span>
        <div class="track"><div class="fill" style="width:${(r.n / maxSrc) * 100}%"></div></div>
        <span class="v">${r.n}</span></div>`).join("")}</fieldset>

    <fieldset><legend>Fit distribution</legend>
      ${s.fitBuckets.map((r) => `<div class="bar">
        <span>${esc(r.bucket)}</span>
        <div class="track"><div class="fill" style="width:${(r.n / s.total) * 100}%"></div></div>
        <span class="v">${r.n}</span></div>`).join("")}</fieldset>

    <fieldset><legend>Pipeline</legend>
      ${Object.entries(s.byStatus).sort((a, c) => c[1] - a[1]).map(([k, v]) =>
        `<span class="pill s-${k}">${esc(k)} ${v}</span> `).join("")}</fieldset>

    <div class="muted">Last sweep: ${s.lastRunAt ? ago(s.lastRunAt) : "never"}
      ${s.lastRunNew ? `· ${s.lastRunNew} new` : ""}</div>`;
}

// ============================================================ profile
function openProfile() {
  open({
    id: "profile", title: "Profile.exe", icon: "👤", w: 600, h: 560,
    render: async (b) => {
      b.innerHTML = `<div class="loading">▓▒░</div>`;
      const p = await api("/profile");
      if (!p) { b.innerHTML = `<div class="empty">No profile. Copy <code>profile.example.json</code> to <code>profile.json</code>.</div>`; return; }

      const f = (k, label, type = "text") =>
        `<div class="k">${label}</div><input type="${type}" data-k="${k}" value="${esc(p[k] ?? "")}">`;
      const list = (k, label) =>
        `<div class="k">${label}</div><input type="text" data-k="${k}" data-list="1" value="${esc((p[k] ?? []).join(", "))}">`;

      b.innerHTML = `
        <fieldset><legend>Identity — used to autofill forms</legend>
          <div class="kv">
            ${f("firstName", "First name")}${f("lastName", "Last name")}
            ${f("email", "Email", "email")}${f("phone", "Phone")}
            ${f("location", "Location")}${f("linkedin", "LinkedIn")}
            ${f("github", "GitHub")}${f("portfolio", "Portfolio")}
          </div></fieldset>

        <fieldset><legend>Eligibility — hard filters</legend>
          <div class="kv">
            ${f("school", "School")}${f("degree", "Degree")}
            ${f("gradMonth", "Grad (YYYY-MM)")}${f("gpa", "GPA")}
            <div class="k">Work authorized</div>
            <input type="checkbox" data-k="workAuthorized" data-bool="1" ${p.workAuthorized ? "checked" : ""}>
            <div class="k">Needs sponsorship</div>
            <input type="checkbox" data-k="needsSponsorship" data-bool="1" ${p.needsSponsorship ? "checked" : ""}>
          </div></fieldset>

        <fieldset><legend>Preferences — drive the fit score</legend>
          <div class="kv">
            ${list("targetTitles", "Target titles")}
            ${list("skills", "Skills")}
            ${list("preferredLocations", "Locations")}
            ${list("blockedCompanies", "Blocked companies")}
            ${list("blockedKeywords", "Blocked keywords")}
            <div class="k">Remote OK</div>
            <input type="checkbox" data-k="remoteOk" data-bool="1" ${p.remoteOk ? "checked" : ""}>
            <div class="k">Locations only</div>
            <input type="checkbox" data-k="locationStrict" data-bool="1" ${p.locationStrict ? "checked" : ""}>
          </div>
          <div class="muted" style="margin-top:5px">
            Comma-separated. Locations normally just add points, which is why a
            great San Francisco role can still out-rank a good New York one.
            <b>Locations only</b> makes them a wall instead — anything not in your
            list is hidden. A role posted in several cities still counts if one of
            them is yours. Re-score after changing this.
          </div></fieldset>

        <fieldset><legend>Voice — for cover letters</legend>
          <textarea data-k="voiceSamples" data-lines="1" rows="5"
            placeholder="Paste your own writing…">${esc((p.voiceSamples ?? []).join("\n\n"))}</textarea>
          <div class="row" style="margin-top:5px">
            <button id="pVoice">✨ Distil voice card</button>
            <span class="muted">${p.voiceCard ? "card saved" : "no card yet"}</span></div>
          ${p.voiceCard ? `<div class="desc" style="margin-top:5px;max-height:110px">${esc(p.voiceCard)}</div>` : ""}
        </fieldset>

        <div class="row">
          <button id="pSave" class="primary">💾 Save profile</button>
          <button id="pRescore">♻ Re-score all jobs</button>
        </div>
        <div class="muted" style="margin-top:5px">
          Bullet bank lives in <code>profile.json</code> — edit it there for now.</div>`;

      b.querySelector("#pSave").onclick = async () => {
        const next = { ...p };
        b.querySelectorAll("[data-k]").forEach((el) => {
          const k = el.dataset.k;
          if (el.dataset.bool) next[k] = el.checked;
          else if (el.dataset.list) next[k] = el.value.split(",").map((s) => s.trim()).filter(Boolean);
          else if (el.dataset.lines) next[k] = el.value.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
          else next[k] = el.value;
        });
        S.profile = await api("/profile", { method: "PUT", body: next });
        toast("Profile saved", "Re-score to apply it to existing jobs", "ok");
      };
      b.querySelector("#pRescore").onclick = async () => {
        const r = await api("/rescore", { method: "POST" });
        toast("Re-scored", `${r.changed} updated, ${r.dropped} dropped`, "ok");
        loadJobs(); refreshStats();
      };
      b.querySelector("#pVoice").onclick = async (e) => {
        e.target.disabled = true; e.target.textContent = "working…";
        try { await api("/voicecard", { method: "POST" }); toast("Voice card built", "", "ok"); closeWin("profile"); openProfile(); }
        catch (err) { toast("Couldn't build card", err.message, "err"); e.target.disabled = false; e.target.textContent = "✨ Distil voice card"; }
      };
    },
  });
}

// ============================================================ settings
function openSettings() {
  open({
    id: "settings", title: "Settings", icon: "⚙️", w: 560, h: 520,
    render: async (b) => {
      b.innerHTML = `<div class="loading">▓▒░</div>`;
      const [st, companies] = await Promise.all([api("/settings"), api("/companies")]);
      S.settings = st;

      b.innerHTML = `
        <fieldset><legend>Sweeping</legend>
          <div class="kv">
            <div class="k">Poll interval (min)</div>
            <input type="number" min="5" max="1440" data-s="pollIntervalMinutes" value="${esc(st.pollIntervalMinutes)}">
            <div class="k">Min fit score to keep</div>
            <input type="number" min="0" max="100" data-s="minFitScore" value="${esc(st.minFitScore)}">
            <div class="k">Ghost after (days)</div>
            <input type="number" min="0" max="365" data-s="ghostAfterDays" value="${esc(st.ghostAfterDays)}">
          </div>
          <div class="muted" style="margin-top:5px">
            Minimum 5 min. Postings appear a few times an hour, not a few times a second —
            polling faster just gets you rate-limited.</div></fieldset>

        <fieldset><legend>Appearance</legend>
          <div class="kv">
            <div class="k">Theme</div>
            <select data-s="theme">
              ${Object.entries({
                glam: "Glam ✧ purple leopard",
                bubblegum: "Bubblegum ✧ pink leopard",
                cyber: "Cyber ✧ electric blue",
                98: "Windows 98",
                xp: "Windows XP",
                aero: "Frutiger Aero",
                boring: "Boring (focus mode)",
              }).map(([t, label]) =>
                `<option value="${t}"${st.theme === t ? " selected" : ""}>${label}</option>`).join("")}
            </select>
            <div class="k">CRT scanlines</div>
            <input type="checkbox" data-s="crt" data-bool="1" ${st.crt === "1" ? "checked" : ""}>
            <div class="k">Mascot &amp; butterflies</div>
            <input type="checkbox" data-s="mascot" data-bool="1" ${st.mascot === "1" ? "checked" : ""}>
            <div class="k">Marquee speed (px/sec)</div>
            <input type="number" min="10" max="200" step="5" data-s="marqueeSpeed"
                   value="${esc(st.marqueeSpeed)}">
          </div>
          <div class="muted" style="margin-top:5px">
            Lower marquee speed = slower and easier to read. Hovering the bar pauses it.
          </div></fieldset>

        <fieldset><legend>Watchlist — ${companies.length} boards</legend>
          <div class="row" style="margin-bottom:6px">
            <input type="text" id="cName" placeholder="Company" style="width:120px">
            <select id="cAts">${st.supportedAts.map((a) => `<option>${a}</option>`).join("")}</select>
            <input type="text" id="cSlug" placeholder="board-slug" style="width:110px">
            <button id="cAdd">+ Add</button>
          </div>
          <div style="max-height:180px;overflow:auto">
            <table>${companies.map((c) => `<tr>
              <td><input type="checkbox" data-tog="${c.id}" ${c.enabled ? "checked" : ""}></td>
              <td><b>${esc(c.name)}</b></td>
              <td class="muted">${esc(c.ats)}/${esc(c.slug)}</td>
              <td>${c.last_err ? `<span class="pill s-rejected" title="${esc(c.last_err)}">err</span>` : ""}</td>
              <td><button data-del="${c.id}">✕</button></td></tr>`).join("")}</table>
          </div>
          <div class="muted" style="margin-top:5px">
            <code>npm run discover</code> auto-adds boards from the Simplify feeds ·
            <code>npm run verify -- --fix</code> disables dead ones.</div></fieldset>

        <fieldset><legend>Move to another machine</legend>
          <div class="row">
            <button id="bkExp">💾 Export backup</button>
            <button id="bkImp">📂 Import backup</button>
            <input type="file" id="bkFile" accept="application/json,.json" hidden>
          </div>
          <div class="muted" style="margin-top:5px">
            The repo carries the code; this carries <b>you</b> — profile, resume files,
            settings, and every application you're tracking. The 3,000 discovered jobs
            aren't in it; a sweep rebuilds those in about two minutes.
            Importing merges, and the newer edit wins, so it's safe to run twice.
          </div>
          <div id="bkOut" style="margin-top:6px"></div></fieldset>

        <button id="sSave" class="primary">💾 Save settings</button>`;

      b.querySelector("#sSave").onclick = async () => {
        const patch = {};
        b.querySelectorAll("[data-s]").forEach((el) => {
          patch[el.dataset.s] = el.dataset.bool ? (el.checked ? "1" : "0") : el.value;
        });
        S.settings = await api("/settings", { method: "PUT", body: patch });
        applyTheme();
        toast("Settings saved", "", "ok");
      };
      // A plain navigation, not fetch — the server sends content-disposition, so
      // the browser writes the file to Downloads instead of us building a blob.
      b.querySelector("#bkExp").onclick = () => {
        location.href = "/api/backup";
        toast("Backup exported", "Check your Downloads folder", "ok");
      };
      const bkFile = b.querySelector("#bkFile");
      b.querySelector("#bkImp").onclick = () => bkFile.click();
      bkFile.onchange = async () => {
        const f = bkFile.files?.[0];
        if (!f) return;
        const out = b.querySelector("#bkOut");
        out.innerHTML = `<div class="loading">▓▒░ restoring…</div>`;
        try {
          const r = await api("/restore", { method: "POST", body: JSON.parse(await f.text()) });
          out.innerHTML = `<fieldset><legend>Restored</legend>
            ${r.profile ? "Profile · " : ""}${r.resumes} resume${r.resumes === 1 ? "" : "s"} ·
            ${r.settings} settings · ${r.applications} application${r.applications === 1 ? "" : "s"}
            ${r.skipped ? ` · ${r.skipped} skipped` : ""}</fieldset>`;
          S.settings = await api("/settings");
          applyTheme();
          refreshStats();
        } catch (e) {
          out.innerHTML = `<fieldset><legend>⚠ Couldn't restore</legend>${esc(e.message)}</fieldset>`;
        }
        bkFile.value = "";
      };
      b.querySelector("#cAdd").onclick = async () => {
        try {
          await api("/companies", { method: "POST", body: {
            name: b.querySelector("#cName").value.trim(),
            ats: b.querySelector("#cAts").value,
            slug: b.querySelector("#cSlug").value.trim(),
          }});
          closeWin("settings"); openSettings(); toast("Added", "Sweep to pull its jobs", "ok");
        } catch (e) { toast("Couldn't add", e.message, "err"); }
      };
      b.querySelectorAll("[data-tog]").forEach((el) => el.addEventListener("change", () =>
        api(`/companies/${el.dataset.tog}/toggle`, { method: "POST", body: { enabled: el.checked } })));
      b.querySelectorAll("[data-del]").forEach((el) => el.addEventListener("click", async () => {
        await api(`/companies/${el.dataset.del}`, { method: "DELETE" });
        closeWin("settings"); openSettings();
      }));
    },
  });
}

// ============================================================ activity
function openActivity() {
  open({
    id: "activity", title: "Activity", icon: "📟", w: 480, h: 400,
    render: async (b) => {
      const ev = await api("/feed?limit=120");
      b.innerHTML = ev.length
        ? `<table>${ev.map((e) => `<tr>
            <td class="muted" style="width:70px">${ago(e.created_at)}</td>
            <td style="width:90px"><span class="pill">${esc(e.kind)}</span></td>
            <td>${e.company ? `<b>${esc(e.company)}</b> ` : ""}${esc(e.detail || "")}</td>
          </tr>`).join("")}</table>`
        : `<div class="empty">${girl("work", "md")}Nothing yet.</div>`;
    },
  });
}

// ============================================================ about
function openAbout() {
  open({
    id: "about", title: "About JobSweep", icon: "💿", w: 420, h: 420,
    render: (b) => {
      b.innerHTML = `
        <div style="text-align:center;padding:8px">
          ${girl("sweep", "md")}
          <h2 style="margin:4px 0">JobSweep v0.2</h2>
          <div class="muted">an early-career job aggregator<br>that refuses to auto-submit</div>
        </div>
        <fieldset><legend>Why no auto-submit?</legend>
          Auto-submitting violates most job-board terms of service and gets accounts
          banned. More practically: 200 silently-submitted half-wrong applications are
          worse than 20 good ones. JobSweep does all the work — finds, scores, tailors,
          fills — and leaves the final click to you.</fieldset>
        <fieldset><legend>Sources</legend>
          SimplifyJobs feeds · Greenhouse · Lever · Ashby · SmartRecruiters —
          all public APIs, no scraping.</fieldset>`;
    },
  });
}

// ============================================================ sweep
async function sweep() {
  const btn = getBody("feed")?.querySelector("#sweepBtn");
  const bar = getBody("feed")?.querySelector("#sweepBar");
  if (btn) { btn.disabled = true; btn.textContent = "⟳ sweeping…"; }
  if (bar) bar.innerHTML = `<div class="progress"><div class="b"></div></div>`;
  document.getElementById("sweepDot").classList.add("on");
  try {
    const r = await api("/ingest?wait=1", { method: "POST" });
    toast(r.inserted ? `${r.inserted} new roles` : "No new roles",
      `${r.scanned} scanned${r.errors.length ? ` · ${r.errors.length} sources failed` : ""}`,
      r.inserted ? "ok" : "");
    if (r.newJobs?.length) pushMarquee(r.newJobs);
    await loadJobs(); await refreshStats();
  } catch (e) {
    toast("Sweep failed", e.message, "err");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "⟳ SWEEP"; }
    if (bar) bar.innerHTML = "";
    document.getElementById("sweepDot").classList.remove("on");
  }
}

/**
 * The old marquee used a fixed 42s animation, so a long list of matches flew
 * past unreadably. Duration is now derived from the actual pixel width at a
 * constant, readable speed — long lists scroll for longer, not faster.
 * Hover pauses it (see .marquee-bar:hover in the CSS).
 */
function setMarquee(html) {
  const t = document.getElementById("marqueeTrack");
  t.innerHTML = html;
  const pxPerSec = Number(S.settings.marqueeSpeed) || 45;
  const distance = t.scrollWidth + t.parentElement.clientWidth;
  t.style.animationDuration = `${Math.max(12, distance / pxPerSec)}s`;
}

function pushMarquee(jobs) {
  const items = jobs.slice(0, 25).map((j) => `♡ [${j.fit}] ${j.company} — ${j.title}`);
  setMarquee(items.join(`<span class="sep">✦</span>`) || "no new roles");
}

// ============================================================ boot
function applyTheme() {
  document.body.dataset.theme = S.settings.theme ?? "glam";
  document.body.dataset.crt = S.settings.crt ?? "1";
  document.body.dataset.mascot = S.settings.mascot ?? "1";
  // Re-time the marquee in place, so a speed change takes effect without a reload.
  setMarquee(document.getElementById("marqueeTrack").innerHTML);
}

function tickClock() {
  const d = new Date();
  document.getElementById("clock").textContent =
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

async function boot() {
  buildIcons();
  mountDecor();
  tickClock();
  setInterval(tickClock, 20_000);
  try {
    [S.settings, S.statuses] = await Promise.all([api("/settings"), api("/statuses")]);
    applyTheme();
  } catch { /* first run before the server is warm */ }

  openFeed();
  await refreshStats();

  const top = S.jobs.slice(0, 25).map((j) => `♡ [${j.fit_score}] ${j.company} — ${j.title}`);
  setMarquee(top.join(`<span class="sep">✦</span>`) || "no jobs yet — hit SWEEP to start");

  // Poll for background sweeps started by the scheduler.
  setInterval(async () => {
    const before = S.stats?.total ?? 0;
    await refreshStats();
    if ((S.stats?.total ?? 0) > before) {
      toast("New roles found", `${S.stats.total - before} added by the scheduler`, "ok");
      loadJobs();
    }
  }, 60_000);
}

boot();
