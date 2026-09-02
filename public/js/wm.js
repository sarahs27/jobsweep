/* Tiny window manager: draggable, resizable, minimisable Win98 windows. */

const desktop = document.getElementById("desktop");
const tasks = document.getElementById("tasks");
const wins = new Map();
let z = 10;

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function focusWin(id) {
  const w = wins.get(id);
  if (!w) return;
  w.el.classList.remove("min");
  w.el.style.zIndex = ++z;
  for (const [k, v] of wins) {
    v.el.classList.toggle("inactive", k !== id);
    v.task?.classList.toggle("active", k === id);
  }
}

export function isOpen(id) { return wins.has(id); }
export function getBody(id) { return wins.get(id)?.el.querySelector(".winbody"); }

export function closeWin(id) {
  const w = wins.get(id);
  if (!w) return;
  w.onClose?.();
  w.el.remove();
  w.task?.remove();
  wins.delete(id);
}

/**
 * open({id, title, icon, w, h, x, y, render, onClose})
 * render(bodyEl) is called once on creation; re-focus if already open.
 */
export function open({ id, title, icon = "🗔", w = 640, h = 440, x, y, render, onClose }) {
  if (wins.has(id)) { focusWin(id); return wins.get(id).el; }

  const n = wins.size;
  const left = x ?? Math.min(120 + n * 26, Math.max(20, innerWidth - w - 20));
  const top = y ?? Math.min(46 + n * 24, Math.max(30, innerHeight - h - 60));

  const el = document.createElement("div");
  el.className = "win";
  el.style.cssText = `left:${left}px;top:${top}px;width:${w}px;height:${h}px;z-index:${++z}`;
  el.innerHTML = `
    <div class="titlebar">
      <span class="ico">${icon}</span>
      <span class="t">${esc(title)}</span>
      <button class="tbtn" data-a="min" title="Minimise">_</button>
      <button class="tbtn" data-a="max" title="Maximise">▢</button>
      <button class="tbtn" data-a="close" title="Close">✕</button>
    </div>
    <div class="winbody"></div>
    <div class="resize"></div>`;
  desktop.appendChild(el);

  const task = document.createElement("button");
  task.className = "task";
  task.innerHTML = `${icon} ${esc(title)}`;
  task.onclick = () => {
    if (el.classList.contains("min") || el.classList.contains("inactive")) focusWin(id);
    else el.classList.add("min");
  };
  tasks.appendChild(task);

  wins.set(id, { el, task, onClose });

  el.addEventListener("mousedown", () => focusWin(id), true);
  el.querySelector(".titlebar").addEventListener("mousedown", (e) => {
    if (e.target.closest(".tbtn")) return;
    drag(e, el);
  });
  el.querySelector(".titlebar").addEventListener("dblclick", (e) => {
    if (!e.target.closest(".tbtn")) el.classList.toggle("max");
  });
  el.querySelector(".resize").addEventListener("mousedown", (e) => resize(e, el));
  el.querySelectorAll(".tbtn").forEach((b) => {
    b.onclick = () => {
      const a = b.dataset.a;
      if (a === "close") closeWin(id);
      else if (a === "min") el.classList.add("min");
      else el.classList.toggle("max");
    };
  });

  render?.(el.querySelector(".winbody"));
  focusWin(id);
  return el;
}

function drag(e, el) {
  if (el.classList.contains("max")) return;
  e.preventDefault();
  const r = el.getBoundingClientRect();
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  const move = (ev) => {
    el.style.left = Math.max(-r.width + 90, Math.min(innerWidth - 60, ev.clientX - dx)) + "px";
    el.style.top = Math.max(24, Math.min(innerHeight - 60, ev.clientY - dy)) + "px";
  };
  const up = () => { removeEventListener("mousemove", move); removeEventListener("mouseup", up); };
  addEventListener("mousemove", move);
  addEventListener("mouseup", up);
}

function resize(e, el) {
  e.preventDefault(); e.stopPropagation();
  const r = el.getBoundingClientRect();
  const sx = e.clientX, sy = e.clientY;
  const move = (ev) => {
    el.style.width = Math.max(300, r.width + ev.clientX - sx) + "px";
    el.style.height = Math.max(180, r.height + ev.clientY - sy) + "px";
  };
  const up = () => { removeEventListener("mousemove", move); removeEventListener("mouseup", up); };
  addEventListener("mousemove", move);
  addEventListener("mouseup", up);
}

// --- toasts -----------------------------------------------------------------
export function toast(title, body = "", kind = "") {
  const t = document.createElement("div");
  t.className = `toast ${kind}`;
  t.innerHTML = `<div class="h">${esc(title)}</div>${body ? `<div>${esc(body)}</div>` : ""}`;
  document.getElementById("toasts").appendChild(t);
  t.onclick = () => t.remove();
  setTimeout(() => t.remove(), kind === "err" ? 9000 : 4500);
}

// --- api helper -------------------------------------------------------------
export async function api(path, opts = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { "content-type": "application/json" },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data;
}
