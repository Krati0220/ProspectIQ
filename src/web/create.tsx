import React, { useRef, useState } from "react";
import { api, fmt, go, type Campaign } from "./shared";
function Upload({
  label,
  ext,
  limit,
  file,
  set,
}: {
  label: string;
  ext: string;
  limit: string;
  file: File | null;
  set: (v: File | null) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={"upload " + (over ? "over" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        set(e.dataTransfer.files[0] || null);
      }}
    >
      <span className="filetag">{ext.toUpperCase()}</span>
      <strong>{label}</strong>
      <span>{file ? file.name : "Choose a file or drop it here"}</span>
      <small>{file ? fmt(file.size) + " bytes" : limit}</small>
      <input
        aria-label={label}
        type="file"
        accept={"." + ext}
        onChange={(e) => set(e.target.files?.[0] || null)}
      />
    </label>
  );
}
export function Create({
  draft,
  done,
}: {
  draft?: Campaign;
  done?: () => void;
}) {
  const [name, setName] = useState(draft?.name || ""),
    [csv, setCsv] = useState<File | null>(null),
    [pdf, setPdf] = useState<File | null>(null),
    [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const id = useRef(draft?.id || "");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!csv || (!pdf && !draft?.pdf_name)) {
      setError("Select both input files.");
      return;
    }
    if (csv.size > 64 * 1024 * 1024 || (pdf && pdf.size > 10 * 1024 * 1024)) {
      setError("The CSV limit is 64 MiB and the PDF limit is 10 MiB.");
      return;
    }
    setError("");
    try {
      setBusy("Creating campaign…");
      if (!id.current)
        id.current = (await api<{ id: string }>("campaigns", "POST", { name })).id;
      if (pdf) {
        setBusy("Reading ICP PDF…");
        await api("campaigns/" + id.current + "/icp", "PUT", pdf);
      }
      setBusy("Checking CSV records…");
      await api("campaigns/" + id.current + "/leads", "PUT", csv);
      if (done) done();
      else go(id.current);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <a className="back" href="#">
        Campaigns
      </a>
      <div className="pageTitle">
        <div>
          <h1>{draft ? "Finish import" : "New campaign"}</h1>
          <p>
            Upload your list and the profile that defines a qualified buyer.
          </p>
        </div>
      </div>
      <form className="panel formPanel createPanel" onSubmit={submit}>
        <label className="field">
          Campaign name
          <input
            required
            maxLength={100}
            value={name}
            disabled={!!id.current || !!busy}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Market research · North America"
          />
        </label>
        <div className="two">
          <Upload
            label="Lead list"
            ext="csv"
            limit="Up to 64 MiB"
            file={csv}
            set={setCsv}
          />
          <Upload
            label="Ideal customer profile"
            ext="pdf"
            limit={
              draft?.pdf_name
                ? "Uploaded · " + draft.pdf_name
                : "Searchable PDF · up to 10 MiB"
            }
            file={pdf}
            set={setPdf}
          />
        </div>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <a href="#">Cancel</a>
          <button disabled={!!busy}>{busy || "Import and preprocess"}</button>
        </div>
      </form>
    </>
  );
}
