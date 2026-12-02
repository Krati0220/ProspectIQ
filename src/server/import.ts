import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { open } from "node:fs/promises";
import type { PoolClient } from "pg";
import { records } from "./csv";
import { Problem } from "./db";
import {
  norm,
  get,
  validEmail,
  companyEvidence,
  titleEvidence,
  evidenceKey,
  type Row,
} from "./rules";
export async function pdfText(path: string) {
  const f = await open(path);
  const sig = Buffer.alloc(1024);
  try {
    await f.read(sig);
  } finally {
    await f.close();
  }
  if (!sig.includes("%PDF-")) throw new Problem(422, "Choose a valid ICP PDF.");
  let text: string;
  try {
    const result = await promisify(execFile)(
      process.env.PDFTOTEXT_BIN || "pdftotext",
      ["-layout", "-enc", "UTF-8", path, "-"],
      { maxBuffer: 4_000_000, timeout: 30000 },
    );
    text = result.stdout.replace(/\0/g, "").trim();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw new Problem(
        503,
        "The server requires Poppler (pdftotext) for PDF uploads.",
      );
    throw new Problem(
      422,
      "The PDF could not be read. Try an unlocked, text-based PDF.",
    );
  }
  if (text.length < 20 || text.length > 120000)
    throw new Problem(
      422,
      "Use a searchable ICP PDF with 20–120,000 characters of text. Scans require OCR first.",
    );
  return text;
}
export async function importCsv(db: PoolClient, id: string, path: string) {
  let headers: string[] | undefined,
    num = 0;
  const seen = new Set<string>(),
    batch: unknown[][] = [];
  async function save() {
    if (!batch.length) return;
    const cols = 8,
      values = batch
        .map(
          (_, i) =>
            "(" +
            Array.from(
              { length: cols },
              (_, j) => "$" + (i * cols + j + 1),
            ).join(",") +
            ", $" +
            (batch.length * cols + 1) +
            ")",
        )
        .join(",");
    await db.query(
      "INSERT INTO leads(num,line,raw,email,outcome,detail,company_key,title_key,campaign) VALUES " +
        values,
      [...batch.flat(), id],
    );
    batch.length = 0;
  }
  for await (const rec of records(path)) {
    if (!headers) {
      if (!rec.cells) throw new Problem(422, "Invalid CSV header.");
      headers = rec.cells.map((x) => x.trim());
      const keys = headers.map(norm);
      if (
        !headers.length ||
        headers.length > 250 ||
        keys.some((k) => !k) ||
        new Set(keys).size !== keys.length
      )
        throw new Problem(
          422,
          "CSV headers must be unique and nonempty (maximum 250).",
        );
      if (
        !keys.some((x) =>
          ["email", "emailaddress", "workemail", "businessemail"].includes(x),
        )
      )
        throw new Problem(422, "The CSV is missing an Email column.");
      continue;
    }
    if (++num > 150000)
      throw new Problem(413, "The limit is 150,000 records per campaign.");
    let raw: Row = {},
      email = "",
      outcome = "company_pending",
      detail: string | null = null;
    if (
      !rec.cells ||
      rec.cells.length !== headers.length ||
      rec.cells.some((s) => s.includes("\0"))
    ) {
      outcome = "parse_error";
      detail = rec.error || "Incorrect field count or invalid character.";
    } else {
      raw = Object.fromEntries(headers.map((h, i) => [h, rec.cells![i]]));
      email = get(raw, "email").toLowerCase();
      if (!email) outcome = "blank_email";
      else if (!validEmail(email)) outcome = "malformed_email";
      else if (seen.has(email)) outcome = "duplicate_email";
      else seen.add(email);
    }
    batch.push([
      num,
      rec.line,
      JSON.stringify(raw),
      email || null,
      outcome,
      detail,
      outcome === "company_pending" ? evidenceKey(companyEvidence(raw)) : null,
      outcome === "company_pending" ? evidenceKey(titleEvidence(raw)) : null,
    ]);
    if (batch.length >= 400) await save();
  }
  if (!headers || !num)
    throw new Problem(422, "The CSV needs a header and at least one lead.");
  await save();
  return headers;
}
