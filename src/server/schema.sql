CREATE TABLE IF NOT EXISTS campaigns (
 id uuid PRIMARY KEY, owner text NOT NULL, name text NOT NULL,
 status text NOT NULL DEFAULT 'draft', stage text NOT NULL DEFAULT 'inputs',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 headers jsonb NOT NULL DEFAULT '[]', icp text, pdf_name text, csv_name text,
 company_prompt text, title_prompt text, model text, error text,
 lease uuid, lease_until timestamptz, retry_at timestamptz, attempts int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS campaigns_owner ON campaigns(owner,created_at DESC);
CREATE INDEX IF NOT EXISTS campaigns_jobs ON campaigns(status,retry_at,updated_at);
CREATE TABLE IF NOT EXISTS leads (
 campaign uuid NOT NULL REFERENCES campaigns ON DELETE CASCADE, num int NOT NULL,
 line int NOT NULL, raw jsonb NOT NULL, email text, outcome text NOT NULL,
 detail text, company_fit boolean, company_reason text, title_fit boolean, title_reason text,
 cleaned jsonb, company_key text, title_key text, PRIMARY KEY(campaign,num)
);
CREATE INDEX IF NOT EXISTS leads_queue ON leads(campaign,outcome,num);
CREATE INDEX IF NOT EXISTS leads_company_key ON leads(campaign,company_key);
CREATE INDEX IF NOT EXISTS leads_title_key ON leads(campaign,title_key);
CREATE TABLE IF NOT EXISTS fit_cache (
 campaign uuid NOT NULL REFERENCES campaigns ON DELETE CASCADE, stage text NOT NULL,
 evidence_key text NOT NULL, fit boolean NOT NULL, reason text NOT NULL,
 PRIMARY KEY(campaign,stage,evidence_key)
);
