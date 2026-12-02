import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool, transaction } from "./db";
import {
  generate,
  classify,
  ModelError,
  modelName,
  type Decision,
  type Input,
} from "./model";
import {
  get,
  domainCheck,
  cleaned,
  companyEvidence,
  titleEvidence,
  type Row,
} from "./rules";
type Job = {
  id: string;
  lease: string;
  stage: string;
  icp: string;
  company_prompt: string;
  title_prompt: string;
  model: string;
  attempts: number;
};
async function claim(): Promise<Job | undefined> {
  const lease = randomUUID();
  const res = await pool.query(
    `WITH candidate AS (
 SELECT id FROM campaigns WHERE status='running' AND (lease_until IS NULL OR lease_until<now())
 AND (retry_at IS NULL OR retry_at<=now()) ORDER BY updated_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
 UPDATE campaigns c SET lease=$1, lease_until=now()+interval '110 seconds',updated_at=now()
 FROM candidate WHERE c.id=candidate.id RETURNING c.*`,
    [lease],
  );
  return res.rows[0];
}
async function commit(job: Job, fn: (db: PoolClient) => Promise<void>) {
  return transaction(async (db) => {
    const { rowCount } = await db.query(
      "SELECT 1 FROM campaigns WHERE id=$1 AND lease=$2 AND status='running' FOR UPDATE",
      [job.id, job.lease],
    );
    if (!rowCount) return;
    await fn(db);
    await db.query(
      "UPDATE campaigns SET lease=NULL,lease_until=NULL,retry_at=NULL,attempts=0,error=NULL,updated_at=now() WHERE id=$1",
      [job.id],
    );
  });
}
async function advance(job: Job, status: string, stage: string) {
  await commit(job, async (db) => {
    await db.query("UPDATE campaigns SET status=$2,stage=$3 WHERE id=$1", [
      job.id,
      status,
      stage,
    ]);
  });
}
async function score(job: Job) {
  const company = job.stage === "company",
    stage = company ? "company" : "title",
    key = company ? "company_key" : "title_key",
    pending = stage + "_pending";
  const { rows } = await pool.query(
    "SELECT num,raw," +
      key +
      " AS key FROM leads WHERE campaign=$1 AND outcome=$2 ORDER BY num LIMIT 32",
    [job.id, pending],
  );
  if (!rows.length) {
    await advance(job, "running", company ? "title" : "finalize");
    return;
  }
  const unique = new Map<string, Row>();
  let length = 0;
  for (const row of rows) {
    if (unique.has(row.key)) continue;
    const evidence = company
      ? companyEvidence(row.raw)
      : titleEvidence(row.raw);
    const size = JSON.stringify(evidence).length;
    if (unique.size && (unique.size >= 12 || length + size > 30000)) break;
    if (size > 90000)
      throw new ModelError(
        "One evidence record exceeds the model input limit. Shorten its source text in a new campaign.",
        false,
      );
    unique.set(row.key, evidence);
    length += size;
  }
  const cached = await pool.query(
    "SELECT evidence_key AS id, fit,reason FROM fit_cache WHERE campaign=$1 AND stage=$2 AND evidence_key=ANY($3::text[])",
    [job.id, stage, [...unique.keys()]],
  );
  const decisions: Decision[] = cached.rows;
  const have = new Set(decisions.map((x) => x.id));
  const fresh: Input[] = [];
  const keys: string[] = [];
  for (const [id, evidence] of unique) {
    if (have.has(id)) continue;
    if (
      !Object.values(evidence).some(Boolean) ||
      (!company && !evidence.title)
    ) {
      decisions.push({
        id,
        fit: false,
        reason: company
          ? "No company evidence supplied."
          : "Job title is missing.",
      });
      continue;
    }
    keys.push(id);
    fresh.push({ id: String(keys.length), evidence });
  }
  if (fresh.length) {
    const answer = await classify(
      stage,
      company ? job.company_prompt : job.title_prompt,
      fresh,
      job.model,
    );
    for (const x of answer)
      decisions.push({ ...x, id: keys[Number(x.id) - 1] });
  }
  await commit(job, async (db) => {
    const payload = JSON.stringify(decisions);
    await db.query(
      `INSERT INTO fit_cache(campaign,stage,evidence_key,fit,reason)
 SELECT $1,$2,id,fit,reason FROM jsonb_to_recordset($3::jsonb) AS x(id text,fit boolean,reason text) ON CONFLICT DO NOTHING`,
      [job.id, stage, payload],
    );
    await db.query(
      "UPDATE leads l SET " +
        stage +
        "_fit=x.fit," +
        stage +
        "_reason=x.reason,outcome=CASE WHEN x.fit THEN $4::text ELSE $5::text END FROM jsonb_to_recordset($3::jsonb) AS x(id text,fit boolean,reason text) WHERE l.campaign=$1 AND l.outcome=$2 AND l." +
        key +
        "=x.id",
      [
        job.id,
        pending,
        payload,
        company ? "title_pending" : "post_pending",
        stage + "_no_fit",
      ],
    );
  });
}
async function finalize(job: Job) {
  const { rows } = await pool.query(
    "SELECT num,raw,email FROM leads WHERE campaign=$1 AND outcome='post_pending' ORDER BY num LIMIT 500",
    [job.id],
  );
  if (!rows.length) {
    await advance(job, "complete", "complete");
    return;
  }
  const update = rows.map((r) => {
    const site = get(r.raw, "domain"),
      check = domainCheck(r.email, site);
    return {
      num: r.num,
      outcome: check === "ok" ? "qualified" : check,
      detail:
        check === "ok"
          ? "Company email and domain checks passed."
          : check === "personal_email"
            ? "Public mailbox differs from the company domain."
            : site
              ? "Email domain does not match the company website."
              : "Company website or domain is missing.",
      cleaned: check === "ok" ? cleaned(r.raw, r.email) : null,
    };
  });
  await commit(job, async (db) => {
    await db.query(
      `UPDATE leads l SET outcome=x.outcome,detail=x.detail,cleaned=x.cleaned FROM jsonb_to_recordset($2::jsonb) AS x(num int,outcome text,detail text,cleaned jsonb) WHERE l.campaign=$1 AND l.num=x.num`,
      [job.id, JSON.stringify(update)],
    );
  });
}
export async function tick() {
  const job = await claim();
  if (!job) return false;
  try {
    if (job.stage === "prompts") {
      const prompts = await generate(job.icp, job.model || modelName());
      await commit(job, async (db) => {
        await db.query(
          "UPDATE campaigns SET company_prompt=$2,title_prompt=$3,status='review',stage='review' WHERE id=$1",
          [job.id, prompts.company, prompts.title],
        );
      });
    } else if (job.stage === "finalize") await finalize(job);
    else await score(job);
  } catch (e) {
    const message =
      e instanceof ModelError
        ? e.message
        : "Batch interrupted. Check database and model connectivity, then resume.";
    const retry =
      (!(e instanceof ModelError) || e.retryable) && job.attempts < 3;
    await pool.query(
      `UPDATE campaigns SET status=$3,error=$4,lease=NULL,lease_until=NULL,attempts=attempts+1,
 retry_at=now()+$5::int*interval '1 second',updated_at=now() WHERE id=$1 AND lease=$2`,
      [
        job.id,
        job.lease,
        retry ? "running" : "failed",
        message,
        2 ** (job.attempts + 1),
      ],
    );
  }
  return true;
}
export function startWorkers() {
  const count = Math.max(1, Math.min(4, Number(process.env.WORKERS) || 2));
  let stopped = false;
  async function loop() {
    while (!stopped) {
      let worked = false;
      try {
        worked = await tick();
      } catch (e) {
        console.error(
          "Worker database error",
          e instanceof Error ? e.name : "unknown",
        );
      }
      await new Promise((r) => setTimeout(r, worked ? 40 : 1200));
    }
  }
  for (let i = 0; i < count; i++) void loop();
  return () => {
    stopped = true;
  };
}
