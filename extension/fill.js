/* ============================================================================
   JobSweep Autofill — content script.

   Runs on the live application page and fills it in from your JobSweep profile.
   It NEVER clicks submit. It highlights everything it touched and everything it
   couldn't work out, so you can scan the form in about five seconds and send it.

   The hard parts, and how they're handled:
   - React/Vue controlled inputs ignore `el.value = x`. We call the *native*
     value setter off the prototype and dispatch bubbling input+change events,
     which is what the frameworks actually listen for.
   - Labels are wildly inconsistent across ATSs, so a field's identity is a
     "context string" pooled from label, aria-label, placeholder, name, id, and
     nearby text — then matched against ordered patterns, specific first.
   - Resume upload needs a real File on a real FileList; DataTransfer is the
     only way to synthesise one.
   ========================================================================== */

(() => {
  const API = "http://localhost:4173";
  const TAG = "[jobsweep]";

  // ---------------------------------------------------------------- utils
  const norm = (s) => (s || "").toLowerCase().replace(/[\s ]+/g, " ").trim();
  const visible = (el) => {
    if (el.disabled || el.readOnly) return false;
    if (el.type === "hidden") return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none" && st.opacity !== "0";
  };

  /** Everything nearby that might tell us what this field is. */
  function context(el) {
    const bits = [];
    const push = (s) => { if (s) bits.push(norm(s)); };

    for (const l of el.labels || []) push(l.innerText);
    const ariaBy = el.getAttribute("aria-labelledby");
    if (ariaBy) {
      for (const id of ariaBy.split(/\s+/)) push(document.getElementById(id)?.innerText);
    }
    push(el.getAttribute("aria-label"));
    push(el.placeholder);
    push(el.name);
    push(el.id);
    push(el.getAttribute("data-qa"));
    push(el.getAttribute("data-automation-id"));
    push(el.getAttribute("autocomplete"));

    // Closest wrapper that also holds a label-ish node. Bounded so we don't
    // slurp the entire form into one field's context.
    let node = el.parentElement;
    for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
      const lab = node.querySelector("label, legend, .label, [class*='label']");
      if (lab && !lab.contains(el)) { push(lab.innerText); break; }
    }
    return bits.join(" | ").slice(0, 400);
  }

  // Ordered: first match wins, so specific patterns must precede generic ones.
  // `not` disqualifies a match outright (a "company name" field is not a name).
  const FIELDS = [
    ["first_name",   /\b(first[\s_-]*name|given[\s_-]*name|fname|forename)\b/],
    ["last_name",    /\b(last[\s_-]*name|family[\s_-]*name|surname|lname)\b/],
    ["preferred_name", /\b(preferred|nick)[\s_-]*name\b/],
    ["email",        /\b(e-?mail)\b/],
    ["phone",        /\b(phone|mobile|cell|telephone|tel)\b/],
    ["linkedin",     /\blinked ?in\b/],
    ["github",       /\b(git ?hub|source ?control)\b/],
    ["portfolio",    /\b(portfolio|personal (site|website)|website|url|homepage)\b/],
    ["school",       /\b(school|university|college|institution|alma)\b/],
    ["degree",       /\bdegree\b/],
    ["discipline",   /\b(discipline|major|field of study|concentration)\b/],
    ["gpa",          /\bgpa|grade point\b/],
    ["grad_year",    /\b(graduation|grad)[\s_-]*(year|date)|year of graduation|expected grad/],
    ["start_date",   /\b(start date|available|availability|when can you start)\b/],
    ["location",     /\b(city|location|where are you (based|located)|current (city|location))\b/],
    ["address",      /\b(street|address line|mailing address)\b/],
    ["state",        /\b(state|province|region)\b/],
    ["zip",          /\b(zip|postal)\b/],
    ["country",      /\bcountry\b/],
    ["work_authorized", /\b(authoriz|authoris)\w*\s+to work|legally (able|authorized)|work permit|eligible to work/],
    ["sponsorship",  /\b(sponsor|visa|h-?1b|immigration)\w*/],
    ["cover_letter", /\bcover ?letter\b/],
    ["why",          /\bwhy (do you |are you )?(want|interested|excited|applying)|why (this|our) (company|role|team)/],
    ["pronouns",     /\bpronoun/],
    ["gender",       /\bgender\b/],
    ["race",         /\b(race|ethnic)/],
    ["veteran",      /\bveteran|protected veteran\b/],
    ["disability",   /\bdisabilit/],
    ["hispanic",     /\bhispanic|latin/],
    ["how_heard",    /\bhow did you (hear|find)|referral source|source\b/],
    ["full_name",    /\b(full[\s_-]*name|your name|candidate name|^name$|\bname\b)/,
                     /\b(company|employer|school|university|college|file|user|account|reference|supervisor|manager)\b/],
    ["resume",       /\b(resume|cv|curriculum)\b/],
  ];

  function identify(ctx) {
    for (const [key, re, not] of FIELDS) {
      if (not && not.test(ctx)) continue;
      if (re.test(ctx)) return key;
    }
    return null;
  }

  // ------------------------------------------------------- value setting
  /**
   * React/Vue track value on the DOM node and skip re-render if their cached
   * value matches. Going through the prototype's native setter bypasses their
   * override, then bubbling input+change makes them notice.
   */
  function setNativeValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    el.focus();
    if (setter) setter.call(el, value); else el.value = value;
    for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  const YES = /^(yes|y|true|1|i am|i do|authorized)/i;

  /** Fuzzy-pick an <option>: exact, then prefix, then substring. */
  function pickOption(sel, want) {
    const w = norm(want);
    if (!w) return false;
    const opts = [...sel.options].filter((o) => o.value !== "" && !/^(select|choose|--)/i.test(norm(o.text)));
    const by = (test) => opts.find((o) => test(norm(o.text)) || test(norm(o.value)));
    const hit =
      by((t) => t === w) ||
      by((t) => t.startsWith(w)) ||
      by((t) => t.includes(w)) ||
      (YES.test(w) ? by((t) => /^yes\b/.test(t)) : by((t) => /^no\b/.test(t)));
    if (!hit) return false;
    setNativeValue(sel, hit.value);
    return true;
  }

  /** Radio groups: click the option whose label matches. */
  function pickRadio(els, want) {
    const w = norm(want);
    const scored = els.map((el) => ({ el, ctx: context(el) }));
    const hit =
      scored.find((s) => s.ctx.split("|").some((p) => norm(p) === w)) ||
      scored.find((s) => s.ctx.includes(w)) ||
      (YES.test(w) ? scored.find((s) => /\byes\b/.test(s.ctx)) : scored.find((s) => /\bno\b/.test(s.ctx)));
    if (!hit) return false;
    hit.el.click();
    return true;
  }

  // --------------------------------------------------------- file upload
  async function attachResume(input, resume) {
    if (!resume?.dataUrl) return false;
    try {
      const blob = await (await fetch(resume.dataUrl)).blob();
      const file = new File([blob], resume.filename || "resume.pdf",
        { type: blob.type || "application/pdf" });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      for (const t of ["input", "change"]) input.dispatchEvent(new Event(t, { bubbles: true }));
      return true;
    } catch (e) {
      console.warn(TAG, "resume attach failed:", e);
      return false;
    }
  }

  // ------------------------------------------------------------ marking
  function mark(el, state) {
    const box = el.closest("label, .field, [class*='field'], [class*='form-group']") || el;
    box.style.outline = state === "filled" ? "2px solid #b26bff"
      : state === "review" ? "2px dashed #ff5fa2" : "";
    box.style.outlineOffset = "2px";
    if (state === "review") box.title = "JobSweep couldn't fill this — needs you";
  }

  // --------------------------------------------------------------- main
  async function fill(data) {
    const f = data.fields || {};
    const filled = [];
    const skipped = [];

    // Value for a detected key. Everything is a string; "" means "no answer".
    const valueFor = (key) => {
      switch (key) {
        case "first_name": return f.first_name;
        case "last_name": return f.last_name;
        case "full_name": return f.full_name;
        case "preferred_name": return f.first_name;
        case "email": return f.email;
        case "phone": return f.phone;
        case "linkedin": return f.linkedin;
        case "github": return f.github;
        case "portfolio": return f.website;
        case "school": return f.school;
        case "degree": return f.degree;
        case "discipline": return f.discipline;
        case "gpa": return f.gpa;
        case "grad_year": return f.graduation;
        case "location": return f.location;
        case "state": return f.state;
        case "zip": return f.zip;
        case "country": return f.country || "United States";
        case "work_authorized": return f.work_authorized;
        case "sponsorship": return f.requires_sponsorship;
        case "cover_letter": return f.cover_letter;
        case "why": return f.cover_letter;
        case "pronouns": return f.pronouns;
        case "how_heard": return f.how_heard;
        // Demographics are deliberately left blank — those are yours to answer.
        case "gender": case "race": case "veteran": case "disability": case "hispanic":
          return "";
        default: return "";
      }
    };

    // --- radio groups first, so we don't treat them as loose inputs ---
    const radios = [...document.querySelectorAll("input[type=radio]")].filter(visible);
    const groups = new Map();
    for (const r of radios) {
      const k = r.name || context(r);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    for (const [, els] of groups) {
      const key = identify(context(els[0]));
      const want = key ? valueFor(key) : "";
      if (!key || !want) { skipped.push(key || "unknown radio"); els.forEach((e) => mark(e, "review")); continue; }
      if (pickRadio(els, want)) { filled.push(key); els.forEach((e) => mark(e, "filled")); }
      else { skipped.push(key); els.forEach((e) => mark(e, "review")); }
    }

    // --- text inputs, textareas, selects ---
    const controls = [...document.querySelectorAll(
      "input:not([type=radio]):not([type=checkbox]):not([type=submit]):not([type=button]), textarea, select",
    )].filter(visible);

    for (const el of controls) {
      const ctx = context(el);
      const key = identify(ctx);

      if (el.type === "file") {
        if (await attachResume(el, data.resume)) { filled.push("resume"); mark(el, "filled"); }
        else { skipped.push("resume"); mark(el, "review"); }
        continue;
      }

      if (!key) { mark(el, "review"); skipped.push(ctx.split("|")[0] || "unlabelled"); continue; }

      const want = valueFor(key);
      if (!want) { mark(el, "review"); skipped.push(key); continue; }

      // Don't clobber something you already typed.
      if (el.value && norm(el.value) !== "") { filled.push(key + " (kept yours)"); continue; }

      const ok = el.tagName === "SELECT" ? pickOption(el, want) : (setNativeValue(el, want), true);
      if (ok) { filled.push(key); mark(el, "filled"); }
      else { skipped.push(key); mark(el, "review"); }
    }

    return { filled, skipped, url: location.href };
  }

  // Exposed for the popup, which injects this file then calls it.
  window.__jobsweepFill = fill;
  window.__jobsweepClear = () => {
    for (const el of document.querySelectorAll("[style*='outline']")) {
      el.style.outline = ""; el.style.outlineOffset = "";
    }
  };
})();
