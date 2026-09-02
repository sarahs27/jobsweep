import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { ROOT, num, logEvent } from "../db/db.ts";
import * as api from "./api.ts";
import { HttpError } from "./api.ts";

const PORT = Number(process.env.PORT ?? 4173);
const PUBLIC = join(ROOT, "public");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function send(res: ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(json);
}

// 25 MB by default: a backup carries your resume PDFs inline as base64.
async function readBody(req: IncomingMessage, max = 25_000_000): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new HttpError(413, "body too large");
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid JSON body");
  }
}

async function serveStatic(url: string, res: ServerResponse) {
  // normalize() then reject traversal — public/ must stay a jail.
  const rel = normalize(url === "/" ? "/index.html" : url).replace(/^(\.\.[/\\])+/, "");
  const file = join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end("forbidden"); return; }
  try {
    const s = await stat(file);
    if (!s.isFile()) throw new Error("not a file");
    const buf = await readFile(file);
    res.writeHead(200, {
      "content-type": MIME[extname(file)] ?? "application/octet-stream",
      "cache-control": "no-cache",
    });
    res.end(buf);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("404");
  }
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const p = url.pathname;
  const q = url.searchParams;
  const m = req.method ?? "GET";

  // The autofill extension calls this server from whatever ATS page you're on,
  // so its requests are cross-origin. Only chrome-extension:// origins are
  // allowed — a random website must not be able to read your profile.
  const origin = req.headers.origin;
  if (origin?.startsWith("chrome-extension://") || origin?.startsWith("moz-extension://")) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("access-control-allow-headers", "content-type");
    res.setHeader("access-control-allow-methods", "GET,POST,PUT,DELETE,OPTIONS");
  }
  if (m === "OPTIONS") { res.writeHead(204).end(); return; }

  if (!p.startsWith("/api/")) return serveStatic(p, res);

  const id = () => {
    const n = Number(p.split("/")[3]);
    if (!Number.isInteger(n)) throw new HttpError(400, "bad id");
    return n;
  };

  // --- reads ---
  if (m === "GET" && p === "/api/jobs")     return send(res, 200, api.listJobs(q));
  if (m === "GET" && p === "/api/stats")    return send(res, 200, api.stats());
  if (m === "GET" && p === "/api/feed")     return send(res, 200, api.feed(Number(q.get("limit") ?? 40)));
  if (m === "GET" && p === "/api/settings") return send(res, 200, api.readSettings());
  if (m === "GET" && p === "/api/profile")  return send(res, 200, api.readProfile());
  if (m === "GET" && p === "/api/companies")return send(res, 200, api.listCompanies());
  if (m === "GET" && p === "/api/statuses") return send(res, 200, api.STATUSES);
  if (m === "GET" && p === "/api/resumes")  return send(res, 200, api.readResumes());

  // --- backup ---
  // Served as a download so the browser writes the file straight to disk; that
  // file is the whole of you and is the thing you carry to another machine.
  if (m === "GET" && p === "/api/backup") {
    const body = JSON.stringify(api.makeBackup(), null, 2);
    const stamp = new Date().toISOString().slice(0, 10);
    res.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="jobsweep-backup-${stamp}.json"`,
      "cache-control": "no-store",
    });
    return res.end(body);
  }
  if (m === "POST" && p === "/api/restore")
    return send(res, 200, api.loadBackup(await readBody(req)));

  // --- browser extension ---
  if (m === "GET" && p === "/api/extension/match")
    return send(res, 200, api.extensionMatch(q.get("url") ?? ""));
  if (m === "GET" && p === "/api/extension/payload")
    return send(res, 200, api.extensionPayload(q.get("url") ?? "", q.get("variant") ?? undefined));

  // --- resume files ---
  if (m === "GET" && /^\/api\/resumes\/\d+\/file$/.test(p)) {
    const f = api.getResumeFileOr404(id());
    res.writeHead(200, {
      "content-type": f.mime,
      "content-disposition": `inline; filename="${f.filename.replace(/"/g, "")}"`,
      "cache-control": "no-store",
    });
    return res.end(Buffer.from(f.bytes));
  }
  if (m === "POST" && p === "/api/resumes")
    return send(res, 200, api.uploadResume(await readBody(req)));
  if (m === "POST" && /^\/api\/resumes\/\d+\/parse$/.test(p))
    return send(res, 200, await api.parseResumeInto(id(), !!(await readBody(req)).overwrite));
  if (m === "POST" && /^\/api\/resumes\/\d+\/default$/.test(p))
    return send(res, 200, api.makeDefaultResume(id()));
  if (m === "DELETE" && /^\/api\/resumes\/\d+$/.test(p))
    return send(res, 200, api.removeResume(id()));
  if (m === "GET" && /^\/api\/jobs\/\d+$/.test(p))          return send(res, 200, api.getJob(id()));
  if (m === "GET" && /^\/api\/jobs\/\d+\/autofill$/.test(p))return send(res, 200, api.autofillPayload(id()));
  if (m === "POST" && /^\/api\/jobs\/\d+\/hydrate$/.test(p))return send(res, 200, await api.hydrate(id()));

  // --- mutations ---
  if (m === "POST" && /^\/api\/jobs\/\d+\/status$/.test(p))
    return send(res, 200, api.setStatus(id(), (await readBody(req)).status));
  if (m === "POST" && /^\/api\/jobs\/\d+\/star$/.test(p))
    return send(res, 200, api.setStarred(id(), !!(await readBody(req)).starred));
  if (m === "POST" && /^\/api\/jobs\/\d+\/notes$/.test(p))
    return send(res, 200, api.setNotes(id(), String((await readBody(req)).notes ?? "")));
  if (m === "POST" && /^\/api\/jobs\/\d+\/tailor$/.test(p)) {
    const b = await readBody(req);
    return send(res, 200, await api.doTailor(id(), b.what ?? "both", b.extra));
  }

  if (m === "POST" && p === "/api/ingest") {
    if (q.get("wait") === "1") return send(res, 200, await api.ingestOnce());
    api.ingestOnce().catch((e) => console.error("ingest failed:", e));
    return send(res, 202, { started: true });
  }
  if (m === "POST" && p === "/api/rescore")   return send(res, 200, api.rescoreAll());
  if (m === "POST" && p === "/api/voicecard") return send(res, 200, await api.doVoiceCard());
  if (m === "PUT"  && p === "/api/settings")  return send(res, 200, api.writeSettings(await readBody(req)));
  if (m === "PUT"  && p === "/api/profile")   return send(res, 200, api.writeProfile(await readBody(req)));
  if (m === "POST" && p === "/api/companies") return send(res, 200, api.addCompany(await readBody(req)));
  if (m === "POST" && /^\/api\/companies\/\d+\/toggle$/.test(p))
    return send(res, 200, api.toggleCompany(id(), !!(await readBody(req)).enabled));
  if (m === "DELETE" && /^\/api\/companies\/\d+$/.test(p))
    return send(res, 200, api.deleteCompany(id()));

  throw new HttpError(404, `no route for ${m} ${p}`);
}

const server = createServer((req, res) => {
  route(req, res).catch((e) => {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    send(res, 500, { error: (e as Error).message ?? "internal error" });
  });
});

// --- scheduler --------------------------------------------------------------
// Re-reads the interval from settings each tick, so changing it in the UI takes
// effect immediately without a restart.
let timer: NodeJS.Timeout | null = null;
function schedule() {
  if (timer) clearTimeout(timer);
  const minutes = Math.max(5, num("pollIntervalMinutes") || 10);
  timer = setTimeout(async () => {
    try {
      const r = await api.ingestOnce();
      if (r?.inserted) console.log(`[sweep] ${r.inserted} new roles`);
    } catch (e) {
      console.error("[sweep] failed:", (e as Error).message);
    }
    schedule();
  }, minutes * 60_000);
  timer.unref?.();
}

server.listen(PORT, () => {
  logEvent("ingest_run", "server started");
  console.log(`\n  ╔══════════════════════════════════════╗`);
  console.log(`  ║   J O B S W E E P   ▓▒░  v0.2        ║`);
  console.log(`  ╚══════════════════════════════════════╝`);
  console.log(`\n  ▸ http://localhost:${PORT}`);
  console.log(`  ▸ sweeping every ${Math.max(5, num("pollIntervalMinutes") || 10)} min`);
  console.log(`  ▸ ctrl-c to stop\n`);
  schedule();
});
