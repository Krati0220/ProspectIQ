import React from "react";
type Stats = Record<string, number>;
export type Campaign = {
  id: string;
  name: string;
  status: string;
  stage: string;
  created_at: string;
  updated_at: string;
  total: number;
  qualified: number;
  pdf_name?: string;
  csv_name?: string;
  company_prompt?: string;
  title_prompt?: string;
  fingerprint?: string;
  model?: string;
  error?: string;
  stats: Stats;
  headers: string[];
};
export type Lead = {
  num: number;
  line: number;
  name: string;
  title: string;
  company: string;
  email: string | null;
  outcome: string;
  detail: string | null;
  company_fit: boolean | null;
  title_fit: boolean | null;
  company_reason: string | null;
  title_reason: string | null;
  raw: Record<string, string>;
  cleaned: Record<string, string> | null;
};
export const stages: Record<string, string> = {
  inputs: "Inputs",
  prompts: "Generate prompts",
  review: "Review prompts",
  company: "Company fit",
  title: "Title fit",
  finalize: "Data checks",
  complete: "Complete",
};
export const labels: Record<string, string> = {
  draft: "Draft",
  running: "Processing",
  review: "Awaiting review",
  complete: "Complete",
  paused: "Paused",
  failed: "Needs attention",
  blank_email: "Blank email",
  malformed_email: "Malformed email",
  duplicate_email: "Duplicate email",
  parse_error: "CSV parse error",
  company_no_fit: "Company no-fit",
  title_no_fit: "Title no-fit",
  personal_email: "Personal email",
  domain_mismatch: "Domain mismatch",
  fit: "Fit",
  no_fit: "No fit",
  qualified: "Qualified",
  company_pending: "Awaiting company fit",
  title_pending: "Awaiting title fit",
  post_pending: "Awaiting data checks",
};
export const dropped = [
  "parse_error",
  "blank_email",
  "malformed_email",
  "duplicate_email",
  "company_no_fit",
  "title_no_fit",
  "personal_email",
  "domain_mismatch",
];
export const fmt = (n: number = 0) => new Intl.NumberFormat().format(n);
export function go(id = "") {
  location.hash = id;
}
export function pill(key: string) {
  return (
    <span className={"pill " + key}>{labels[key] || stages[key] || key}</span>
  );
}
export async function api<T = unknown>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const file = data instanceof File;
  const r = await fetch("/api/" + path, {
    method,
    headers: file
      ? {
          "X-Filename": encodeURIComponent(data.name),
          "Content-Type": "application/octet-stream",
        }
      : data
        ? { "Content-Type": "application/json" }
        : undefined,
    body: file ? data : data ? JSON.stringify(data) : undefined,
  });
  const body = await r
    .json()
    .catch(() => ({ error: "Server response was unreadable." }));
  if (!r.ok) throw Error(body.error || "Request failed.");
  return body;
}
export function Metric({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: number;
  accent?: boolean;
}) {
  return (
    <div className={"metric " + (accent ? "accent" : "")}>
      <span>{label}</span>
      <strong>{fmt(value)}</strong>
    </div>
  );
}
