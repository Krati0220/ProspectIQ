import { parse } from "tldts";
import { createHash } from "node:crypto";
export type Row = Record<string, string>;
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const fields = {
  email: ["Email", "Email Address", "Work Email", "Business Email"],
  first: ["First Name", "Given Name"],
  last: ["Last Name", "Surname", "Family Name"],
  full: ["Full Name", "Name"],
  title: ["Title", "Job Title", "Position"],
  company: [
    "Company Name",
    "Organization",
    "Company",
    "Organization Name",
    "Company Name for Emails",
  ],
  domain: [
    "Company Domain",
    "Company Website",
    "Website",
    "Organization Website",
    "Domain",
  ],
};
export function pick(row: Row, names: string[]) {
  const map = new Map(Object.keys(row).map((k) => [norm(k), row[k].trim()]));
  for (const n of names) {
    const v = map.get(norm(n));
    if (v) return v;
  }
  return "";
}
export const get = (r: Row, k: keyof typeof fields) => pick(r, fields[k]);
export const validEmail = (s: string) =>
  s.length <= 254 &&
  s.split("@")[0].length <= 64 &&
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
    s,
  );
const providers = new Set(
  "gmail.com googlemail.com yahoo.com ymail.com hotmail.com outlook.com live.com msn.com icloud.com me.com aol.com protonmail.com proton.me".split(
    " ",
  ),
);
export function hostname(s: string) {
  try {
    const u = new URL(s.includes("://") ? s : "https://" + s);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password
      ? u.hostname
          .toLowerCase()
          .replace(/^www\./, "")
          .replace(/\.$/, "")
      : "";
  } catch {
    return "";
  }
}
export function domainCheck(email: string, website: string) {
  const mail = email.slice(email.lastIndexOf("@") + 1).toLowerCase(),
    company = hostname(website);
  const a = parse(mail, { allowPrivateDomains: true });
  const b = parse(company, { allowPrivateDomains: true });
  const personal = a.domain && providers.has(a.domain);
  if (personal && company !== a.domain) return "personal_email";
  if (!a.domain || !b.domain) return "domain_mismatch";
  if (a.domain === b.domain) return "ok";
  // Names reused across hosted tenant platforms do not establish ownership.
  return a.domainWithoutSuffix === b.domainWithoutSuffix && !a.isPrivate && !b.isPrivate && !personal
    ? "ok"
    : "domain_mismatch";
}
export function cleanPerson(s: string, first = true) {
  const trimmed = s.trim(),
    symbols = trimmed
      .replace(
        /(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\uFE0F\u200D\u20E3])/gu,
        "",
      )
      .replace(/[^\p{L}\p{M}\s.'’\-]/gu, "");
  const bare = first
    ? symbols
        .trim()
        .replace(
          /^(?:(?:professor|prof|mrs|miss|mr|ms|dr|sir)(?:\.(?=\p{L})|\.?\s+|\.?$))+/iu,
          "",
        )
    : symbols;
  const tidy = bare.trim().replace(/\s+/g, " ");
  return first && (trimmed !== symbols || bare !== symbols.trim())
    ? tidy.split(" ")[0]
    : tidy;
}
// Match punctuation inside abbreviations, including "I.n.c.", "L,L,C" and "Pte., Ltd.".
const legalWords = [
  "pte ltd",
  "pte limited",
  "pvt ltd",
  "pvt limited",
  "private limited",
  "private ltd",
  "co ltd",
  "co limited",
  "company ltd",
  "company limited",
  "incorporated",
  "corporation",
  "limited",
  "corp",
  "inc",
  "llc",
  "llp",
  "plc",
  "ltd",
  "gmbh",
  "co",
];
const suffixPattern = legalWords
  .map((term) =>
    term
      .split(" ")
      .map((word) => word.split("").join("[.,]?\\s*"))
      .join("[.,\\s]+"),
  )
  .join("|");
const legal = new RegExp(
  "(?:^|[\\s,]+)(?:" + suffixPattern + ")[\\s.,]*$",
  "i",
);
export function cleanCompany(value: string) {
  let s = value.split(/\s+[—–-]\s+|\s*\|\s*/)[0].trim();
  const alias = s.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (
    alias &&
    legal.test(alias[1]) &&
    !legal.test(alias[2]) &&
    /\p{L}/u.test(alias[2])
  )
    s = alias[2];
  let old;
  do {
    old = s;
    s = s.replace(legal, "").trim();
  } while (s !== old);
  return s;
}
export function cleaned(row: Row, email: string) {
  const r = { ...row },
    first = get(row, "first"),
    last = get(row, "last");
  for (const key of Object.keys(r)) {
    const k = norm(key);
    if (fields.email.map(norm).includes(k)) r[key] = email;
    if (fields.first.map(norm).includes(k)) r[key] = cleanPerson(r[key]);
    if (fields.last.map(norm).includes(k)) r[key] = cleanPerson(r[key], false);
    if (fields.company.map(norm).includes(k)) r[key] = cleanCompany(r[key]);
    if (fields.full.map(norm).includes(k))
      r[key] =
        first && last
          ? [cleanPerson(first), cleanPerson(last, false)]
              .filter(Boolean)
              .join(" ")
          : cleanPerson(r[key]);
  }
  return r;
}
export function companyEvidence(r: Row) {
  const excluded =
    /email|phone|linkedin|facebook|twitter|updated|arkaccountid/i;
  const data: Row = {};
  for (const [k, v] of Object.entries(r)) {
    if (
      v.trim() &&
      (/^(?:company|organi[sz]ation)/i.test(k) ||
        /^(?:industry|description|employee count|employees|headcount|website|domain|hq location|headquarters|tech stack)$/i.test(
          k,
        )) &&
      !excluded.test(norm(k))
    )
      data[k] = v.trim();
  }
  if (!data["Company Name"] && get(r, "company"))
    data["Company Name"] = get(r, "company");
  if (!Object.keys(data).length) return data;
  // The supplied CSV uses Company Size for exact counts and Employee Count for ranges.
  const exact = [
    "Company Size",
    "Company Employee Count",
    "Employee Count",
    "Employees",
    "Headcount",
  ]
    .map((name) => pick(r, [name]))
    .find((value) => /^\d+$/.test(value));
  if (exact) {
    data["Exact company headcount"] = exact;
    data["Company Size"] = exact;
    data["Company Employee Count"] = exact;
  }
  data["Company location evidence"] =
    [
      "Company Country",
      "Company Location",
      "Company State",
      "Company City",
      "Headquarters",
      "HQ Location",
    ]
      .map((name) => pick(r, [name]))
      .filter(Boolean)
      .join(", ") || "Unknown";
  return data;
}
export function titleEvidence(r: Row) {
  return {
    title: get(r, "title"),
    seniority: pick(r, ["Seniority", "Job Seniority"]),
    department: pick(r, ["Department", "Function"]),
  };
}
export const evidenceKey = (o: Row) =>
  createHash("sha256")
    .update(JSON.stringify(Object.entries(o).sort()))
    .digest("hex");
export function csvCell(value: string) {
  const guarded = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value)
    ? "'" + value
    : value;
  return '"' + guarded.replaceAll('"', '""') + '"';
}
