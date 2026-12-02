import React, { useEffect, useRef, useState } from "react";
import {
  api,
  dropped,
  fmt,
  labels,
  pill,
  type Campaign,
  type Lead,
} from "./shared";

function FitFilter({
  stage, value, onChange,
}: {
  stage: string; value: string; onChange: (value: string) => void;
}) {
  return (
    <select aria-label={stage + " filter"} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="all">{stage}: all</option>
      <option value="fit">{stage}: fit</option>
      <option value="no_fit">{stage}: no fit</option>
    </select>
  );
}

function verdict(value: boolean | null) {
  return value === null ? <span aria-label="Not scored">—</span> : pill(value ? "fit" : "no_fit");
}

export function Leads({
  c,
  filter,
  setFilter,
}: {
  c: Campaign;
  filter: string;
  setFilter: (k: string) => void;
}) {
  const [q, setQ] = useState(""),
    [companyFit, setCompanyFit] = useState("all"),
    [titleFit, setTitleFit] = useState("all"),
    [page, setPage] = useState(1),
    [result, setResult] = useState<{ count: number; rows: Lead[] } | null>(
      null,
    ),
    [detail, setDetail] = useState<Lead | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api<{ count: number; rows: Lead[] }>(
        "campaigns/" +
          c.id +
          "/rows?" +
          new URLSearchParams({ q, filter, companyFit, titleFit, page: String(page) }),
      )
        .then((r) => {
          if (active) {
            setResult(r);
            setError("");
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }, 140);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, filter, companyFit, titleFit, page, c.id, c.stats.pending, c.status, c.updated_at]);
  function changeFilter(change: (value: string) => void, value: string) {
    change(value);
    setPage(1);
    setResult(null);
    setDetail(null);
    setError("");
  }
  return (
    <section className="panel">
      <div className="sectionHead">
        <h2>Lead decisions</h2>
        <small>{result ? fmt(result.count) + (result.count === 1 ? " lead" : " leads") : ""}</small>
      </div>
      <div className="filters">
        <input
          aria-label="Search leads"
          placeholder="Search leads…"
          value={q}
          onChange={(e) => changeFilter(setQ, e.target.value)}
        />
        <FitFilter stage="Company fit" value={companyFit} onChange={(value) => changeFilter(setCompanyFit, value)} />
        <FitFilter stage="Title fit" value={titleFit} onChange={(value) => changeFilter(setTitleFit, value)} />
        <select
          aria-label="Filter by outcome"
          value={filter}
          onChange={(e) => changeFilter(setFilter, e.target.value)}
        >
          <option value="all">All outcomes</option>
          {[
            "qualified",
            ...dropped,
            "company_pending",
            "title_pending",
            "post_pending",
          ].map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
      </div>
      {error && <p role="alert" className="alert">{error}</p>}
      <div className="scroll tableScroll" tabIndex={0} role="region" aria-label="Lead decisions table">
        <table>
          <thead>
            <tr>
              <th scope="col">Row</th>
              <th scope="col">Lead</th>
              <th scope="col">Company / title</th>
              <th scope="col">Company fit</th>
              <th scope="col">Title fit</th>
              <th scope="col">Outcome</th>
            </tr>
          </thead>
          <tbody>
            {result?.rows.map((l) => (
              <tr key={l.num}>
                <td>{l.num}</td>
                <td>
                  <button className="link" onClick={() => setDetail(l)}>
                    {l.name || "Inspect row " + l.num}
                  </button>
                  <small>{l.email}</small>
                </td>
                <td>
                  {l.company || "—"}
                  <small>{l.title}</small>
                </td>
                <td>{verdict(l.company_fit)}</td>
                <td>{verdict(l.title_fit)}</td>
                <td>{pill(l.outcome)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {result && !result.count && (
        <p className="empty">No leads match these filters.</p>
      )}
      {!result && !error && <p className="empty" role="status">Loading leads…</p>}
      <div className="pagination">
        <span>
          Page {page} of {Math.max(1, Math.ceil((result?.count || 0) / 25))}
        </span>
        <button
          className="secondary"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </button>
        <button
          className="secondary"
          disabled={!result || page * 25 >= result.count}
          onClick={() => setPage(page + 1)}
        >
          Next
        </button>
      </div>
      {detail && <Trail row={detail} close={() => setDetail(null)} />}
    </section>
  );
}
function Trail({ row: r, close }: { row: Lead; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-labelledby="trailTitle">
      <div className="sectionHead flush">
        <div>
          <h2 id="trailTitle">{r.name || "Source record " + r.num}</h2>
          <small>CSV line {r.line}</small>
        </div>
        <button className="secondary" autoFocus onClick={close}>
          Close
        </button>
      </div>
      {pill(r.outcome)}
      <dl>
        {[
          ["Company fit", r.company_reason],
          ["Title fit", r.title_reason],
          ["Data checks", r.detail || labels[r.outcome]],
        ].map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{k}</dt>
            <dd>{v || "Stage not reached"}</dd>
          </React.Fragment>
        ))}
      </dl>
      <details>
        <summary>Source and exported values</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Field</th>
                <th>Original</th>
                {r.cleaned && <th>Export</th>}
              </tr>
            </thead>
            <tbody>
              {Object.entries(r.raw).map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{v || "—"}</td>
                  {r.cleaned && <td>{r.cleaned[k] || "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </dialog>
  );
}
