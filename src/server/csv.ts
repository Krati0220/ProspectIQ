import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
type Parsed = { cells: string[] } | { error: string } | { more: true };
export function parseRecord(text: string): Parsed {
  const cells: string[] = [];
  let field = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else field += c;
      continue;
    }
    if (c === ",") {
      cells.push(field);
      field = "";
      closed = false;
      continue;
    }
    if (closed) {
      if (!/[ \t]/.test(c))
        return { error: "Unexpected character after closing quote." };
      continue;
    }
    if (c === '"') {
      if (field) return { error: "Unexpected quote in an unquoted field." };
      quoted = true;
    } else field += c;
  }
  if (quoted) return { more: true };
  cells.push(field);
  return { cells };
}
export async function* records(path: string) {
  let pending: string[] = [],
    start = 1,
    line = 0;
  // Replay physical lines after a broken multiline record to recover later contacts.
  function* flush(
    force: boolean,
  ): Generator<{ line: number; cells?: string[]; error?: string }> {
    while (pending.length) {
      const text = pending.join("\n"),
        parsed = parseRecord(text);
      if (
        "more" in parsed &&
        !force &&
        pending.length < 128 &&
        text.length < 262144
      )
        return;
      if ("cells" in parsed) {
        yield { line: start, cells: parsed.cells };
        pending = [];
        return;
      }
      yield {
        line: start,
        error:
          "error" in parsed
            ? parsed.error
            : "Unclosed or oversized quoted field.",
      };
      pending.shift();
      start++;
      force = true;
    }
  }
  const stream = createReadStream(path, { encoding: "utf8" });
  try {
    for await (const physical of createInterface({
      input: stream,
      crlfDelay: Infinity,
    })) {
      line++;
      if (!pending.length) {
        if (!physical.trim()) continue;
        start = line;
      }
      pending.push(line === 1 ? physical.replace(/^\uFEFF/, "") : physical);
      yield* flush(false);
    }
    yield* flush(true);
  } finally {
    stream.destroy();
  }
}
