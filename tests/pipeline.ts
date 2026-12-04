import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { init, pool, transaction } from "../src/server/db";
import { records } from "../src/server/csv";
import {
  cleanPerson,
  cleanCompany,
  domainCheck,
  validEmail,
  csvCell,
  cleaned,
  companyEvidence,
} from "../src/server/rules";
import { tick } from "../src/server/worker";
import { importCsv, pdfText } from "../src/server/import";
import { request } from "./http";
import { pdf } from "./fixtures";
const dir = await mkdtemp(join(tmpdir(), "piq-test-"));
const log = (s: string) => console.log("PASS  " + s);
for (const [x, expected] of [
  ["Dr. Mary Ann", "Mary"],
  ["Jane Smith", "Jane Smith"],
  ["Prof. John", "John"],
  ["Dr. Jane", "Jane"],
  ["🎯 Ana María", "Ana"],
  ["先生 李", "先生 李"],
  ["Prof. Dr. John", "John"],
  ["Sir Henry", "Henry"],
  ["Mrs. Evans", "Evans"],
  ["Professor Asha", "Asha"],
  ["Mrinal", "Mrinal"],
  ["O’Neil", "O’Neil"],
])
  assert.equal(cleanPerson(x), expected, x);
for (const [x, expected] of [
  [
    "Forceget Supply Chain Logistics - Powered by AI",
    "Forceget Supply Chain Logistics",
  ],
  ["TFWW, Inc (TForce Worldwide)", "TForce Worldwide"],
  ["Acme Inc", "Acme"],
  ["Northwind LLC", "Northwind"],
  ["Example Ltd.", "Example"],
  ["Atlas, Pte., Ltd.", "Atlas"],
  ["Harbor, Co., Ltd.", "Harbor"],
  ["ACME, L.L.P.", "ACME"],
  ["Arbor, I.n.c.", "Arbor"],
  ["Delta, C.o. L.t.d.", "Delta"],
  ["Lincoln", "Lincoln"],
])
  assert.equal(cleanCompany(x), expected, x);
for (const host of "gmail.com googlemail.com yahoo.com ymail.com hotmail.com outlook.com live.com msn.com icloud.com me.com aol.com protonmail.com proton.me".split(
  " ",
)) {
  assert.equal(domainCheck("j@" + host, "acme.com"), "personal_email");
  assert.equal(domainCheck("j@" + host, host), "ok");
}
for (const [mail, site, verdict] of [
  ["lee@otherco.com", "acme.com", "domain_mismatch"],
  ["j@acme.io", "https://www.acme.co.uk/x", "ok"],
  ["j@news.acme.com", "acme.com", "ok"],
  ["j@acme-other.com", "acme.com", "domain_mismatch"],
  ["j@acme.com", "", "domain_mismatch"],
  ["j@a.github.io", "b.github.io", "domain_mismatch"],
  ["j@a.github.io", "a.vercel.app", "domain_mismatch"],
  ["j@mail.gmail.com", "acme.com", "personal_email"],
])
  assert.equal(domainCheck(mail, site), verdict);
for (const address of [
  "x@",
  "a..b@x.co",
  "@acme.com",
  "a@-acme.co",
  "a b@acme.com",
  "a@acme",
])
  assert.equal(validEmail(address), false, address);
assert.equal(validEmail("a.b+tag@some.acme.co.uk"), true);
assert.equal(csvCell("=1+2"), '"\'=1+2"');
assert.equal(cleaned({ "Full Name": "Dr. Mary Ann" }, "")["Full Name"], "Mary");
assert.equal(companyEvidence({ "Company Size": "139", "Company Employee Count": "201-500" })["Exact company headcount"], "139");
assert.equal(companyEvidence({ "Company Size": "139", "Company Employee Count": "201-500" })["Company Employee Count"], "139");
assert.equal(companyEvidence({ "Company Name": "Example", "Company Country": "", "Country": "Canada" })["Company location evidence"], "Unknown");
assert.deepEqual(companyEvidence({ "Email": "person@example.com" }), {});
log(
  "all brief cleaning examples, mailbox exceptions, name and domain edge cases",
);
try {
  await init();
  const p = join(dir, "mixed.csv");
  await writeFile(
    p,
    '\uFEFFEmail,Notes\r\nfirst@a.com,"line one, ""hi""\nline two"\nwrong"quote,x\na@a.com,ok\nx@x.com,"open\nx@y.com,valid\n',
  );
  const parsed = [];
  for await (const row of records(p)) parsed.push(row);
  assert.deepEqual(
    parsed.map((r) => r.cells?.[0] ?? "error"),
    ["Email", "first@a.com", "error", "a@a.com", "error", "x@y.com"],
  );
  assert.equal(parsed[1].cells?.[1], 'line one, "hi"\nline two');
  log(
    "CSV BOM, quoted comma, escaped quotes, multiline data and recovery after malformed rows",
  );
  const first = await request("GET", "/api/campaigns");
  assert.equal(first.status, 200);
  assert.deepEqual(first.json(), []);
  const cookie = first.cookie;
  const created = await request(
    "POST",
    "/api/campaigns",
    JSON.stringify({ name: "QA market research" }),
    cookie,
  );
  assert.equal(created.status, 201, created.text);
  const id = created.json().id,
    base = "/api/campaigns/" + id;
  const call = (
    method: string,
    path: string,
    body?: string | Buffer,
    mime?: string,
  ) => request(method, base + path, body, cookie, mime);
  assert.equal((await request("GET", base)).status, 404);
  assert.equal((await call("GET", "/export")).status, 409);
  const source = pdf([
    "Active segment: market research firms in North America or Europe.",
    "51-200 employees. Target CMO and Director of Sales.",
  ]);
  const upload = await call("PUT", "/icp", source, "application/pdf");
  assert.equal(upload.status, 200, upload.text);
  assert.match((await call("GET", "/icp")).json().text, /51-200/);
  assert.equal(
    (await call("PUT", "/leads", "Bad,Header\na,b", "text/csv")).status,
    422,
  );
  const head =
    "First Name,Last Name,Email,Company Name,Company Website,Title,Company Industry";
  const lead = (
    email: string,
    domain = "acme.com",
    title = "CMO",
    industry = "research",
  ) =>
    ["Dr. Mary Ann", "Lake", email, "Acme Inc", domain, title, industry].join(
      ",",
    );
  const csv = [
    head,
    lead(""),
    lead("bad@"),
    lead("Mary@Acme.io"),
    lead("mary@acme.io"),
    lead("j@gmail.com"),
    lead("l@otherco.com"),
    lead("n@acme.com", "acme.com", "Marketing Intern"),
    lead("b@build.com", "build.com", "CMO", "construction"),
    lead("yes@gmail.com", "gmail.com"),
    "broken,short",
  ].join("\r\n");
  assert.equal((await call("PUT", "/leads", csv, "text/csv")).status, 200);
  let modelCalls = 0;
  let invalid = false;
  let duplicatePrompts = true;
  const titleInputs: string[] = [];
  globalThis.fetch = async (url, opts) => {
    assert.equal(String(url), "https://test.invalid/v1/chat/completions");
    modelCalls++;
    const messages = JSON.parse(String(opts?.body)).messages,
      system = messages[0].content,
      data = JSON.parse(messages[1].content);
    let content;
    if (data.icp) {
      assert.match(data.icp, /market research/);
      content = {
        company_prompt: "Research firms only.",
        title_prompt: duplicatePrompts ? "research   firms only." : "CMO only.",
      };
    } else {
      assert.match(system, /approved rubric/i);
      if (system.includes("role as a whole")) {
        assert.match(system, /reviewed CMO/i);
        titleInputs.push(...data.map((x: any) => x.evidence.title));
      }
      const results = data.map((x: any) => {
        const pass = x.evidence.title
          ? x.evidence.title === "CMO"
          : x.evidence["Company Industry"] === "research";
        return {
          id: x.id,
          verdict: pass ? "fit" : "no_fit",
          reason: pass
            ? "Matches fixture rubric."
            : "Excluded by fixture rubric.",
        };
      });
      if (invalid) {
        invalid = false;
        results.pop();
      }
      content = { results };
    }
    return Response.json({
      choices: [{ message: { content: JSON.stringify(content) } }],
    });
  };
  await tick();
  const invalidPrompts = (await call("GET", "")).json();
  assert.equal(invalidPrompts.status, "running");
  assert.equal(invalidPrompts.company_prompt, null);
  assert.match(invalidPrompts.error, /different instructions/i);
  duplicatePrompts = false;
  await pool.query("UPDATE campaigns SET retry_at=NULL WHERE id=$1", [id]);
  await tick();
  assert.equal((await call("GET", "")).json().status, "review");
  const identical = await call(
    "POST",
    "/start",
    JSON.stringify({ company_prompt: "Same prompt", title_prompt: " SAME  PROMPT " }),
  );
  assert.equal(identical.status, 400);
  assert.match(identical.json().error, /different instructions/i);
  assert.equal(
    (
      await call(
        "POST",
        "/start",
        JSON.stringify({
          company_prompt: "Research firms only.",
          title_prompt: "Reviewed CMO role.",
        }),
      )
    ).status,
    200,
  );
  invalid = true;
  await tick();
  let detail = (await call("GET", "")).json();
  assert.equal(detail.stats.company_fit, 0);
  assert.match(detail.error, /count/);
  assert.equal((await call("POST", "/pause")).status, 200);
  assert.equal(await tick(), false);
  assert.equal((await call("POST", "/resume")).status, 200);
  // A worker dies after claiming the campaign. A fresh worker can take the expired lease.
  await pool.query(
    "UPDATE campaigns SET lease=$2,lease_until=now()-interval '2 seconds' WHERE id=$1",
    [id, randomUUID()],
  );
  for (let i = 0; i < 20 && (await tick()); i++) {}
  detail = (await call("GET", "")).json();
  assert.equal(detail.status, "complete");
  assert.equal(detail.title_prompt, "Reviewed CMO role.");
  assert.deepEqual(detail.stats, {
    total: 10,
    parse_error: 1,
    blank_email: 1,
    malformed_email: 1,
    duplicate_email: 1,
    preprocessed: 6,
    company_fit: 5,
    company_no_fit: 1,
    title_fit: 4,
    title_no_fit: 1,
    personal_email: 1,
    domain_mismatch: 1,
    qualified: 2,
    pending: 0,
  });
  assert.deepEqual(titleInputs.sort(), ["CMO", "Marketing Intern"]);
  const trail = (await call("GET", "/rows?filter=qualified")).json();
  assert.equal(trail.count, 2);
  assert.equal(trail.rows[0].cleaned["First Name"], "Mary");
  assert.equal(trail.rows[0].raw["First Name"], "Dr. Mary Ann");
  const output = await call("GET", "/export");
  assert.equal(output.status, 200);
  assert.match(output.text, /"Mary","Lake","mary@acme.io","Acme"/);
  assert.equal(output.text.trim().split("\r\n").length, 3);
  assert.equal(
    (await call("GET", "/rows?filter=company_no_fit")).json().rows[0]
      .title_reason,
    null,
  );
  assert.equal((await call("GET", "/rows?companyFit=no_fit")).json().count, 1);
  assert.equal((await call("GET", "/rows?companyFit=fit&titleFit=no_fit")).json().count, 1);
  assert.equal((await call("GET", "/rows?companyFit=fit&titleFit=fit")).json().count, 4);
  assert.equal((await call("GET", "/rows?titleFit=maybe")).status, 400);
  log("rejected identical generated and edited prompts, verified combined verdict filters");
  log(
    "HTTP create, upload, review, edit, score, pause, resume, expired lease, row audit, reporting and CSV export",
  );
  log(
    "invalid model batch rejected atomically, company rejects skip title scoring, repeated evidence cached (" +
      modelCalls +
      " fixture API calls)",
  );
  if (process.env.SAMPLE_CSV) {
    const sid = randomUUID();
    await pool.query(
      "INSERT INTO campaigns(id,owner,name) VALUES($1,'test','supplied input')",
      [sid],
    );
    const h = await transaction((db) =>
      importCsv(db, sid, process.env.SAMPLE_CSV!),
    );
    const r = await pool.query(
      "SELECT outcome,count(*)::int n FROM leads WHERE campaign=$1 GROUP BY outcome",
      [sid],
    );
    console.log(
      "SAMPLE",
      JSON.stringify({
        columns: h.length,
        counts: Object.fromEntries(r.rows.map((x) => [x.outcome, x.n])),
      }),
    );
  }
  if (process.env.SAMPLE_PDF)
    assert.match(await pdfText(process.env.SAMPLE_PDF), /Market Research/i);
  const n = Number(process.env.SCALE_ROWS || 10000);
  const big = [head];
  const companies = Math.min(500, n);
  for (let i = 0; i < n; i++) {
    const host = "firm" + (i % companies) + ".example";
    big.push(lead("person" + i + "@" + host, host));
  }
  const t = performance.now();
  const bigCampaign = (
    await request(
      "POST",
      "/api/campaigns",
      JSON.stringify({ name: "Scale test" }),
      cookie,
    )
  ).json().id;
  const url = "/api/campaigns/" + bigCampaign;
  await request("PUT", url + "/icp", source, cookie, "application/pdf");
  const imported = await request(
    "PUT",
    url + "/leads",
    big.join("\n"),
    cookie,
    "text/csv",
  );
  assert.equal(imported.status, 200, imported.text);
  await tick();
  await request(
    "POST",
    url + "/start",
    JSON.stringify({
      company_prompt: "Research firms only.",
      title_prompt: "Reviewed CMO.",
    }),
    cookie,
  );
  for (
    let i = 0;
    i < Math.ceil(companies / 12) + Math.ceil(n / 500) + 10 && (await tick());
    i++
  ) {}
  const final = (await request("GET", url, undefined, cookie)).json();
  assert.equal(final.stats.qualified, n);
  assert.equal(final.status, "complete");
  const exp = await request("GET", url + "/export", undefined, cookie);
  assert.equal(exp.text.trim().split("\r\n").length, n + 1);
  log(
    n.toLocaleString() +
      " synthetic leads processed and exported in " +
      ((performance.now() - t) / 1000).toFixed(1) +
      " s (embedded PostgreSQL, " +
      companies +
      " distinct company evidence records, fixture model)",
  );
} finally {
  await pool.end();
  await rm(dir, { recursive: true, force: true });
}
