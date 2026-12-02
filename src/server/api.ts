import express from "express";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { once } from "node:events";
import { pool, transaction, Problem } from "./db";
import { pdfText, importCsv } from "./import";
import { modelName, promptFingerprint } from "./model";
import { csvCell, get } from "./rules";
import { promptIssue } from "../prompts";
const publicFields =
  "id,name,status,stage,created_at,updated_at,pdf_name,csv_name,company_prompt,title_prompt,model,error";
const statsSQL = `SELECT count(*)::int total,
 count(*) FILTER (WHERE outcome='parse_error')::int parse_error,
 count(*) FILTER (WHERE outcome='blank_email')::int blank_email,
 count(*) FILTER (WHERE outcome='malformed_email')::int malformed_email,
 count(*) FILTER (WHERE outcome='duplicate_email')::int duplicate_email,
 count(*) FILTER (WHERE company_key IS NOT NULL)::int preprocessed,
 count(*) FILTER (WHERE company_fit)::int company_fit,
 count(*) FILTER (WHERE NOT company_fit)::int company_no_fit,
 count(*) FILTER (WHERE title_fit)::int title_fit,
 count(*) FILTER (WHERE NOT title_fit)::int title_no_fit,
 count(*) FILTER (WHERE outcome='personal_email')::int personal_email,
 count(*) FILTER (WHERE outcome='domain_mismatch')::int domain_mismatch,
 count(*) FILTER (WHERE outcome='qualified')::int qualified,
 count(*) FILTER (WHERE outcome IN ('company_pending','title_pending','post_pending'))::int pending
 FROM leads WHERE campaign=$1`;
export const app = express();
app.disable("x-powered-by");
app.get("/health", async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok" });
});
app.use("/api", (req, res, next) => {
  if (req.method !== "GET" && req.headers.origin) {
    try {
      if (new URL(req.headers.origin).host !== req.headers.host) throw Error();
    } catch {
      return next(new Problem(403, "Cross-origin changes are blocked."));
    }
  }
  let token = req.headers.cookie?.match(
    /(?:^|;\s*)piq=([a-f0-9]{64})(?:;|$)/,
  )?.[1];
  if (!token) {
    token = randomBytes(32).toString("hex");
    res.cookie("piq", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 90 * 86400000,
      path: "/",
    });
  }
  res.locals.owner = createHash("sha256").update(token).digest("hex");
  res.set("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "320kb" }));
app.get("/api/campaigns", async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT c.id,c.name,c.status,c.stage,c.created_at,
 (SELECT count(*)::int FROM leads WHERE campaign=c.id) total,
 (SELECT count(*)::int FROM leads WHERE campaign=c.id AND outcome='qualified') qualified
 FROM campaigns c WHERE owner=$1 ORDER BY created_at DESC`,
    [res.locals.owner],
  );
  res.json(rows);
});
app.post("/api/campaigns", async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > 100)
    throw new Problem(
      400,
      "Enter a campaign name between 1 and 100 characters.",
    );
  const id = randomUUID();
  await pool.query("INSERT INTO campaigns(id,owner,name) VALUES($1,$2,$3)", [
    id,
    res.locals.owner,
    name,
  ]);
  res.status(201).json({ id });
});
app.use("/api/campaigns/:id", async (req, res, next) => {
  const id = req.params.id;
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id))
    throw new Problem(404, "Campaign not found.");
  const { rows } = await pool.query(
    "SELECT " +
      publicFields +
      ",headers FROM campaigns WHERE id=$1 AND owner=$2",
    [id, res.locals.owner],
  );
  if (!rows.length) throw new Problem(404, "Campaign not found.");
  res.locals.c = rows[0];
  next();
});
app.get("/api/campaigns/:id", async (_req, res) => {
  const c = res.locals.c;
  const stats = (await pool.query(statsSQL, [c.id])).rows[0];
  res.json({
    ...c,
    stats,
    fingerprint:
      c.company_prompt && c.title_prompt
        ? promptFingerprint(c.company_prompt, c.title_prompt)
        : null,
  });
});
app.get("/api/campaigns/:id/icp", async (_req, res) => {
  const r = await pool.query("SELECT icp FROM campaigns WHERE id=$1", [
    res.locals.c.id,
  ]);
  res.json({ text: r.rows[0].icp || "" });
});
async function inputFile(
  req: express.Request,
  limit: number,
  run: (path: string) => Promise<void>,
) {
  if (Number(req.headers["content-length"]) > limit)
    throw new Problem(413, "File exceeds the upload limit.");
  const dir = await mkdtemp(join(tmpdir(), "piq-"));
  const path = join(dir, "upload");
  let bytes = 0;
  async function* limited() {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > limit) {
        req.resume();
        throw new Problem(413, "File exceeds the upload limit.");
      }
      yield chunk;
    }
  }
  try {
    await pipeline(limited(), createWriteStream(path));
    if (!bytes) throw new Problem(422, "The uploaded file was empty.");
    await run(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
function checkDraft(status: string) {
  if (status !== "draft")
    throw new Problem(409, "Inputs are locked once preprocessing is complete.");
}
function filename(req: express.Request, fallback: string) {
  try {
    return decodeURIComponent(String(req.headers["x-filename"] || fallback))
      .split(/[\\/]/)
      .pop()!
      .slice(0, 240);
  } catch {
    return fallback;
  }
}
app.put("/api/campaigns/:id/icp", async (req, res) => {
  const c = res.locals.c;
  checkDraft(c.status);
  await inputFile(req, 10 * 1024 * 1024, async (path) => {
    const icp = await pdfText(path);
    const q = await pool.query(
      "UPDATE campaigns SET icp=$2,pdf_name=$3,updated_at=now() WHERE id=$1 AND status='draft'",
      [c.id, icp, filename(req, "ICP.pdf")],
    );
    if (!q.rowCount) throw new Problem(409, "Campaign has already started.");
  });
  res.json({ ok: true });
});
app.put("/api/campaigns/:id/leads", async (req, res) => {
  const c = res.locals.c;
  checkDraft(c.status);
  if (!c.pdf_name) throw new Problem(409, "Upload the ICP PDF first.");
  await inputFile(req, 64 * 1024 * 1024, async (path) => {
    await transaction(async (db) => {
      const state = await db.query(
        "SELECT status FROM campaigns WHERE id=$1 FOR UPDATE",
        [c.id],
      );
      checkDraft(state.rows[0].status);
      const headers = await importCsv(db, c.id, path);
      await db.query(
        "UPDATE campaigns SET status='running',stage='prompts',headers=$2,csv_name=$3,model=$4,updated_at=now() WHERE id=$1",
        [
          c.id,
          JSON.stringify(headers),
          filename(req, "leads.csv"),
          modelName(),
        ],
      );
    });
  });
  res.json({ ok: true });
});
app.post("/api/campaigns/:id/start", async (req, res) => {
  const c = res.locals.c,
    { company_prompt: a, title_prompt: b } = req.body || {};
  if (typeof a !== "string" || typeof b !== "string")
    throw new Problem(400, "Provide both fit prompts.");
  const issue = promptIssue(a, b);
  if (issue) throw new Problem(400, issue);
  const q = await pool.query(
    "UPDATE campaigns SET company_prompt=$2,title_prompt=$3,status='running',stage='company',updated_at=now() WHERE id=$1 AND status='review'",
    [c.id, a.trim(), b.trim()],
  );
  if (!q.rowCount)
    throw new Problem(
      409,
      "This campaign is no longer awaiting prompt review.",
    );
  res.json({ ok: true });
});
app.post("/api/campaigns/:id/:action", async (req, res) => {
  const action = req.params.action;
  if (!["pause", "resume"].includes(action))
    throw new Problem(404, "Unknown action.");
  // Revoking the lease fences out an in-flight response from the previous worker.
  const query =
    action === "pause"
      ? "status='paused',lease=NULL,lease_until=NULL"
      : "status='running',retry_at=NULL,lease=NULL,lease_until=NULL,attempts=0,error=NULL";
  const from =
    action === "pause" ? "status='running'" : "status IN ('paused','failed')";
  const q = await pool.query(
    "UPDATE campaigns SET " +
      query +
      ",updated_at=now() WHERE id=$1 AND " +
      from,
    [res.locals.c.id],
  );
  if (!q.rowCount)
    throw new Problem(
      409,
      "The campaign state has changed. Refresh and retry.",
    );
  res.json({ ok: true });
});
const terminal = [
  "parse_error",
  "blank_email",
  "malformed_email",
  "duplicate_email",
  "company_no_fit",
  "title_no_fit",
  "personal_email",
  "domain_mismatch",
  "qualified",
  "company_pending",
  "title_pending",
  "post_pending",
];
app.get("/api/campaigns/:id/rows", async (req, res) => {
  const c = res.locals.c,
    filter = String(req.query.filter || "all"),
    companyFit = String(req.query.companyFit || "all"),
    titleFit = String(req.query.titleFit || "all"),
    q = String(req.query.q || "").slice(0, 150);
  if (filter !== "all" && !terminal.includes(filter))
    throw new Problem(400, "Invalid row filter.");
  const verdict = (value: string) => {
    if (value === "all") return null;
    if (value === "fit") return true;
    if (value === "no_fit") return false;
    throw new Problem(400, "Invalid fit filter.");
  };
  const page = Math.max(
    1,
    Math.min(100000, parseInt(String(req.query.page)) || 1),
  );
  const cond =
    "campaign=$1 AND ($2='all' OR outcome=$2) AND ($3='' OR strpos(lower(raw::text),lower($3))>0 OR strpos(lower(coalesce(detail,'')),lower($3))>0) AND ($4::boolean IS NULL OR company_fit=$4) AND ($5::boolean IS NULL OR title_fit=$5)";
  const args = [c.id, filter, q, verdict(companyFit), verdict(titleFit)];
  const count = (
    await pool.query("SELECT count(*)::int AS n FROM leads WHERE " + cond, args)
  ).rows[0].n;
  const { rows } = await pool.query(
    "SELECT num,line,raw,cleaned,email,outcome,detail,company_fit,title_fit,company_reason,title_reason FROM leads WHERE " +
      cond +
      " ORDER BY num LIMIT 25 OFFSET $6",
    [...args, (page - 1) * 25],
  );
  res.json({
    count,
    rows: rows.map((r) => {
      const x = r.cleaned || r.raw;
      return {
        ...r,
        name:
          [get(x, "first"), get(x, "last")].filter(Boolean).join(" ") ||
          get(x, "full"),
        company: get(x, "company"),
        title: get(x, "title"),
      };
    }),
  });
});
app.get("/api/campaigns/:id/export", async (req, res) => {
  const c = res.locals.c;
  if (c.status !== "complete")
    throw new Problem(409, "Finish processing before exporting.");
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="qualified-' + c.id + '.csv"',
  });
  const headers: string[] = c.headers;
  res.write("\uFEFF" + headers.map(csvCell).join(",") + "\r\n");
  let cursor = 0;
  while (!res.destroyed) {
    const { rows } = await pool.query(
      "SELECT num,cleaned FROM leads WHERE campaign=$1 AND outcome='qualified' AND num>$2 ORDER BY num LIMIT 400",
      [c.id, cursor],
    );
    if (!rows.length) break;
    const chunk =
      rows
        .map((r) => headers.map((k) => csvCell(r.cleaned[k] || "")).join(","))
        .join("\r\n") + "\r\n";
    if (!res.write(chunk)) {
      const ctrl = new AbortController();
      const abort = () => ctrl.abort();
      res.once("close", abort);
      try {
        await once(res, "drain", { signal: ctrl.signal });
      } finally {
        res.off("close", abort);
      }
    }
    cursor = rows.at(-1).num;
  }
  res.end();
});
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Unknown endpoint." });
});
app.use(express.static(new URL("./web/", import.meta.url).pathname));
app.use(
  (
    err: Error & { status?: number },
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) return next(err);
    const status = err.status || 500;
    if (status >= 500) console.error("Request failed", err.name);
    res
      .status(status)
      .json({
        error:
          err instanceof Problem
            ? err.message
            : status === 500
              ? "The request failed. Check the server connection and try again."
              : "Invalid request.",
      });
  },
);
