import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classify,
  generate,
  modelName,
  promptFingerprint,
  type Decision,
  type Input,
} from "../src/server/model";
import { pdfText } from "../src/server/import";
import { records } from "../src/server/csv";
import { companyEvidence, titleEvidence, type Row } from "../src/server/rules";
const base = resolve(
  fileURLToPath(new URL("../examples/calibration/", import.meta.url)),
);
async function rows(file: string) {
  let headers: string[] | undefined;
  const result: Row[] = [];
  for await (const record of records(join(base, file))) {
    if (!record.cells) throw Error("Invalid calibration CSV");
    if (!headers) {
      headers = record.cells;
      continue;
    }
    result.push(
      Object.fromEntries(headers.map((k, i) => [k, record.cells![i]])),
    );
  }
  return result;
}
if (!process.env.LLM_API_KEY)
  throw Error(
    "Set LLM_API_KEY in .env to run the live calibration. This sends synthetic records to the configured provider.",
  );
const leads = await rows("leads.csv"),
  expected = await rows("expected.csv"),
  model = modelName();
const icp = await pdfText(join(base, "icp.pdf"));
const prompts = await generate(icp, model);
async function batches(stage: string, prompt: string, input: Input[]) {
  const decisions: Decision[] = [];
  for (let i = 0; i < input.length; i += 12)
    decisions.push(
      ...(await classify(stage, prompt, input.slice(i, i + 12), model)),
    );
  return new Map(decisions.map((d) => [d.id, d]));
}
const company = await batches(
  "company",
  prompts.company,
  leads.map((r, i) => ({ id: String(i + 1), evidence: companyEvidence(r) })),
);
// Score titles on reference company positives to isolate title accuracy from company mistakes.
const title = await batches(
  "title",
  prompts.title,
  leads.flatMap((r, i) =>
    expected[i].company === "fit"
      ? [{ id: String(i + 1), evidence: titleEvidence(r) }]
      : [],
  ),
);
function report(name: string, decisions: Map<string, Decision>) {
  let tp = 0,
    tn = 0,
    fp = 0,
    fn = 0;
  const errors = [];
  for (const [id, d] of decisions) {
    const orig = expected[Number(id) - 1],
      gold = orig[name] === "fit";
    if (gold && d.fit) tp++;
    else if (!gold && !d.fit) tn++;
    else {
      if (d.fit) fp++;
      else fn++;
      errors.push({
        row: id,
        expected: orig[name],
        observed: d.fit ? "fit" : "no_fit",
        reason: d.reason,
        reference: orig.rationale,
      });
    }
  }
  const ratio = (a: number, b: number) =>
    b ? Number((a / b).toFixed(3)) : null;
  return {
    cases: decisions.size,
    tp,
    tn,
    fp,
    fn,
    accuracy: ratio(tp + tn, decisions.size),
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    errors,
  };
}
console.log(
  JSON.stringify(
    {
      model,
      prompt_id: promptFingerprint(prompts.company, prompts.title),
      prompts,
      company: report("company", company),
      title: report("title", title),
    },
    null,
    2,
  ),
);
