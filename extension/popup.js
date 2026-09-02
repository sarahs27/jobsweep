/* Popup: figure out which JobSweep job this tab is, pull the autofill payload
   from the local server, inject fill.js, run it, and report back. */

const API = "http://localhost:4173";
const $ = (id) => document.getElementById(id);

let tab = null;
let match = null;

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function activeTab() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  return t;
}

async function boot() {
  tab = await activeTab();

  let variants = [];
  try {
    const r = await fetch(`${API}/api/extension/match?url=${encodeURIComponent(tab.url)}`);
    if (!r.ok) throw new Error(`server said ${r.status}`);
    const d = await r.json();
    match = d.job;
    variants = d.variants ?? [];

    $("job").innerHTML = match
      ? `<div class="co">${esc(match.company)}</div>
         <div class="ti">${esc(match.title)}</div>
         <div class="muted">fit ${match.fit_score} · ${esc(match.status)}</div>`
      : `<div class="muted">Not a job in your JobSweep feed — filling with your
         profile only (no tailored cover letter).</div>`;
  } catch (e) {
    $("job").innerHTML =
      `<div class="muted">Can't reach JobSweep at localhost:4173.<br>
       Start it with <code>npm start</code>, then reopen this.</div>`;
    $("fill").disabled = true;
    return;
  }

  $("variant").innerHTML = variants.length
    ? variants.map((v) => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join("")
    : `<option value="">(no resume uploaded yet)</option>`;
}

$("fill").onclick = async () => {
  const btn = $("fill");
  btn.disabled = true;
  btn.textContent = "✧ filling…";
  try {
    const url = new URL(`${API}/api/extension/payload`);
    url.searchParams.set("url", tab.url);
    if ($("variant").value) url.searchParams.set("variant", $("variant").value);
    const data = await (await fetch(url)).json();

    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["fill.js"] });
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (d) => window.__jobsweepFill(d),
      args: [data],
    });

    const { filled = [], skipped = [] } = res.result ?? {};
    $("out").innerHTML =
      `<div><b>Filled ${filled.length}</b></div>
       <div>${[...new Set(filled)].map((k) => `<span class="pill">${esc(k)}</span>`).join("")}</div>` +
      (skipped.length
        ? `<div style="margin-top:6px"><b>Needs you (${skipped.length})</b></div>
           <div>${[...new Set(skipped)].slice(0, 12)
             .map((k) => `<span class="pill warn">${esc(k)}</span>`).join("")}</div>`
        : `<div style="margin-top:6px">Nothing left over. Scroll up, check it, submit.</div>`);

    // A filled form is a real state worth recording, distinct from "applied" —
    // that one stays your click. Only advances from the untouched statuses, so
    // re-filling something you already sent can't walk the tracker backwards.
    if (match && ["discovered", "queued", "tailored"].includes(match.status)) {
      await fetch(`${API}/api/jobs/${match.id}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "ready_to_apply" }),
      }).catch(() => {});
      match.status = "ready_to_apply";
    }
  } catch (e) {
    $("out").innerHTML = `<div class="pill warn">${esc(e.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = "✧ Fill this application";
  }
};

$("applied").onclick = async () => {
  if (!match) { $("out").innerHTML = `<span class="pill warn">no matching job</span>`; return; }
  await fetch(`${API}/api/jobs/${match.id}/status`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: "applied" }),
  });
  $("applied").textContent = "✓ marked applied";
};

boot();
