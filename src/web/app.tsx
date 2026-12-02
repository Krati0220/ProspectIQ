import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import { Create } from "./create";
import { Detail } from "./detail";
import { api, fmt, go, pill, type Campaign } from "./shared";

const date = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function App() {
  const [route, setRoute] = useState(location.hash.slice(1));
  const [list, setList] = useState<Campaign[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const change = () => setRoute(location.hash.slice(1));
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    if (route) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const rows = await api<Campaign[]>("campaigns");
        if (!active) return;
        setList(rows);
        setError("");
      } catch (e) {
        if (active) setError((e as Error).message);
      } finally {
        if (active) timer = setTimeout(load, 6000);
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [route]);

  return (
    <>
      <header className="topbar">
        <div className="headInner">
          <a href="#" className="brand" aria-label="ProspectIQ home">
            <span className="mark" aria-hidden="true"><i /><i /><i /></span>
            ProspectIQ
          </a>
          <nav aria-label="Main navigation">
            <a className="mainNav" href="#" aria-current={route ? undefined : "page"}>
              Campaigns
            </a>
          </nav>
        </div>
      </header>
      <main>
        {route === "new" ? <Create /> : route ? <Detail key={route} id={route} /> : (
          <>
            <div className="pageTitle">
              <div>
                <h1>Campaigns</h1>
                {list && list.length > 0 && (
                  <p>{fmt(list.length)} {list.length === 1 ? "campaign" : "campaigns"}</p>
                )}
              </div>
              <button onClick={() => go("new")}>
                <span aria-hidden="true">+</span> New campaign
              </button>
            </div>
            {error && <p role="alert" className="alert">{error}</p>}
            <section className="panel" aria-label="Campaign list">
              {list?.length ? (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Campaign</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="numeric">Imported</th>
                        <th scope="col" className="numeric">Qualified</th>
                        <th scope="col">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((c) => (
                        <tr key={c.id}>
                          <td><a className="rowLink" href={"#" + c.id}>{c.name}</a></td>
                          <td>{pill(c.status)}</td>
                          <td className="numeric">{fmt(c.total)}</td>
                          <td className="numeric">{c.status === "draft" ? "—" : fmt(c.qualified)}</td>
                          <td className="dateCell">{date.format(new Date(c.created_at))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty">
                  <h2>{error ? "Campaigns unavailable" : list ? "No campaigns yet" : "Loading campaigns…"}</h2>
                  {!error && list && <p>Start with a lead CSV and an ideal customer profile PDF.</p>}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
