import React, { useEffect, useState } from "react";
import { promptIssue } from "../prompts";
import { Create } from "./create";
import { Leads } from "./decisions";
import { api, dropped, fmt, labels, Metric, pill, stages, type Campaign } from "./shared";

const tabs = ["Overview", "Prompts", "Files", "Leads"] as const;

export function Detail({ id }: { id: string }) {
  const [c, setC] = useState<Campaign | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [tab, setTab] = useState<(typeof tabs)[number]>("Overview");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all");
  const [leadView, setLeadView] = useState(0);
  const [rev, setRev] = useState(0);

  const refresh = () => setRev((v) => v + 1);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const value = await api<Campaign>("campaigns/" + id);
        if (!active) return;
        setC(value);
        setLoadError("");
        if (value.status === "running") timer = setTimeout(load, 1500);
      } catch (e) {
        if (active) {
          setLoadError((e as Error).message);
          timer = setTimeout(load, 5000);
        }
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, rev]);

  async function act(action: string, payload?: unknown) {
    setBusy(true);
    setActionError("");
    try {
      await api("campaigns/" + id + "/" + action, "POST", payload);
      refresh();
      if (action === "start") setTab("Overview");
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (c?.status === "draft") return <Create draft={c} done={refresh} />;
  if (!c) {
    return (
      <>
        <a className="back" href="#">Campaigns</a>
        <p role={loadError ? "alert" : "status"}>{loadError || "Loading campaign…"}</p>
      </>
    );
  }
  function showLeads(outcome: string) {
    setFilter(outcome);
    setLeadView((value) => value + 1);
    setTab("Leads");
  }
  const error = actionError || loadError || c.error;
  return (
    <>
      <a className="back" href="#">Campaigns</a>
      <div className="pageTitle">
        <div>
          <h1>{c.name}</h1>
          <div className="meta">
            {pill(c.status)}
            <span>Created {new Date(c.created_at).toLocaleDateString()}</span>
          </div>
        </div>
        <div className="actions">
          {c.status === "running" && (
            <button className="secondary" disabled={busy} onClick={() => act("pause")}>
              Pause job
            </button>
          )}
          {["paused", "failed"].includes(c.status) && (
            <button disabled={busy} onClick={() => act("resume")}>Resume job</button>
          )}
          {c.status === "complete" && (
            <>
              <button className="secondary" onClick={() => showLeads("qualified")}>
                View qualified leads
              </button>
              <a className="button" href={"/api/campaigns/" + id + "/export"} download>
                Export qualified CSV
              </a>
            </>
          )}
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {c.status === "review" && tab !== "Prompts" && (
        <div className="notice">
          <div>
            <strong>Review required</strong>
            <p>Approve or edit both fit prompts to start qualification.</p>
          </div>
          <button onClick={() => setTab("Prompts")}>Review prompts</button>
        </div>
      )}
      <nav className="tabs" aria-label="Campaign sections">
        {tabs.map((item) => (
          <button
            key={item}
            aria-current={tab === item ? "page" : undefined}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </nav>
      {tab === "Overview" && <Overview c={c} leads={showLeads} />}
      <div hidden={tab !== "Prompts"}>
        <Prompts
          key={c.fingerprint || "generating"}
          c={c}
          busy={busy}
          start={(company, title) => act("start", { company_prompt: company, title_prompt: title })}
        />
      </div>
      {tab === "Files" && <Files c={c} />}
      {tab === "Leads" && <Leads key={leadView} c={c} filter={filter} setFilter={setFilter} />}
    </>
  );
}

function Overview({ c, leads }: { c: Campaign; leads: (outcome: string) => void }) {
  const s = c.stats;
  const steps = ["Import", "Preprocess", "Company fit", "Title fit", "Data checks"];
  const phase = c.stage === "complete" ? 5 : c.stage === "finalize" ? 4 : c.stage === "title" ? 3 : 2;
  const counts =
    c.stage === "company" ? [s.company_fit + s.company_no_fit, s.preprocessed] :
    c.stage === "title" ? [s.title_fit + s.title_no_fit, s.company_fit] :
    c.stage === "finalize" ? [s.qualified + s.personal_email + s.domain_mismatch, s.title_fit] :
    null;
  return (
    <>
      <section className="panel progressPanel" aria-label="Campaign progress">
        <ol className="stepList">
          {steps.map((step, index) => (
            <li className={index < phase ? "done" : ""} key={step} aria-current={index === phase ? "step" : undefined}>
              {step}
            </li>
          ))}
        </ol>
        {phase < steps.length && (
          <>
            <div className="progressHead">
              <strong>{stages[c.stage]}</strong>
              <span>{counts ? fmt(counts[0]) + " of " + fmt(counts[1]) + " leads checked" : fmt(s.pending) + " leads pending"}</span>
            </div>
            {counts && (
              <progress value={counts[0]} max={counts[1] || 1} aria-label={stages[c.stage] + " progress"} />
            )}
          </>
        )}
      </section>
      <div className="overview">
        <section className="panel">
          <div className="sectionHead"><h2>Lead counts</h2></div>
          <div className="metricGrid">
            <Metric label="Imported" value={s.total} />
            <Metric label="After preprocessing" value={s.preprocessed} />
            <Metric label="Final qualified" value={s.qualified} accent />
            <Metric label="Company fit" value={s.company_fit} />
            <Metric label="Title fit" value={s.title_fit} />
          </div>
        </section>
        <section className="panel">
          <div className="sectionHead"><h2>Rejections by reason</h2></div>
          <div className="dropList">
            {dropped.map((key) => (
              <button key={key} onClick={() => leads(key)}>
                <span>{labels[key]}</span><b>{fmt(s[key])}</b>
              </button>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

function Prompts({
  c, busy, start,
}: {
  c: Campaign; busy: boolean; start: (company: string, title: string) => void;
}) {
  const [company, setCompany] = useState(c.company_prompt || "");
  const [title, setTitle] = useState(c.title_prompt || "");
  const editing = c.status === "review";
  const issue = editing ? promptIssue(company, title) : null;
  if (!c.company_prompt && !c.title_prompt) {
    return (
      <section className="panel empty">
        <h2>Fit prompts</h2>
        <p>{c.status === "failed" ? "Resume the job to retry prompt generation." : "Waiting for prompt generation."}</p>
      </section>
    );
  }
  return (
    <section className="panel formPanel" aria-label="Fit prompts">
      <div className="sectionHead flush">
        <h2>{editing ? "Review fit prompts" : "Prompts used"}</h2>
      </div>
      <div className="two">
        <label className="field">
          Company fit
          <textarea readOnly={!editing} maxLength={24000} value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
        <label className="field">
          Title fit
          <textarea readOnly={!editing} maxLength={24000} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </div>
      {issue && <p className="alert" role="status">{issue}</p>}
      <div className="actions split">
        <small>{c.model} · Prompt set <code>{c.fingerprint}</code></small>
        {editing && (
          <button disabled={busy || Boolean(issue)} onClick={() => start(company, title)}>
            Save prompts and run fit
          </button>
        )}
      </div>
    </section>
  );
}

function Files({ c }: { c: Campaign }) {
  const [source, setSource] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  async function toggle() {
    if (source) {
      setSource("");
      return;
    }
    setLoading(true);
    setErr("");
    try {
      setSource((await api<{ text: string }>("campaigns/" + c.id + "/icp")).text);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel formPanel">
      <h2>Source files</h2>
      <div className="fileline">
        <span className="filetag">CSV</span>
        <div><strong>{c.csv_name}</strong><p>{fmt(c.stats.total)} records · {c.headers.length} columns</p></div>
      </div>
      <div className="fileline">
        <span className="filetag">PDF</span>
        <div><strong>{c.pdf_name}</strong><p>Ideal customer profile</p></div>
      </div>
      <button className="secondary" disabled={loading} onClick={toggle}>
        {source ? "Hide ICP text" : loading ? "Loading ICP…" : "View extracted ICP"}
      </button>
      {err && <p className="alert" role="alert">{err}</p>}
      {source && <pre>{source}</pre>}
    </section>
  );
}
