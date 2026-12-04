# ProspectIQ

Qualify outbound leads against an ideal customer profile. Upload a CSV and ICP PDF, review the company and title prompts, then export the contacts that pass both fit checks and the email checks.

## Run locally

You need Node.js 22.12+, PostgreSQL and Poppler (`pdftotext`). Install Poppler with `brew install poppler` on macOS or `sudo apt-get install poppler-utils` on Debian and Ubuntu.

```sh
npm ci
cp .env.example .env
```

Set `DATABASE_URL` and `LLM_API_KEY` in `.env` or `.env.local`. Use a Neon PostgreSQL connection string with its TLS options. The application creates its tables on startup, so the database role needs schema creation privileges. The default chat provider is OpenAI. You can set `LLM_BASE_URL` and `LLM_MODEL` for another provider with a compatible chat completions endpoint and JSON response mode.

```sh
npm run build
npm start
```

The start command loads `.env` and then `.env.local`. Hosting environment variables take precedence. Neon CLI writes its connection variables into `.env.local` when `.env` is absent. Normal queries use pooled `DATABASE_URL`; schema initialization uses `DATABASE_URL_UNPOOLED` when supplied.

Open [localhost:3000](http://localhost:3000). Set `PORT` to change the port. Set `PDFTOTEXT_BIN` if Poppler is outside PATH.

## Use the app

1. Create a campaign with a UTF-8 CSV and a searchable ICP PDF. The CSV must have an email column. The supplied sample also has company, website, title, and firmographic fields.
2. Review the generated prompts and edit the criteria if needed. The **Files** tab shows the extracted ICP text. Starting the job saves the exact prompts for that run.
3. Watch **Overview** for stage progress and rejection counts. Use **Pause job** and **Resume job** if you need to stop or retry. The campaign continues in the background while the server is running.
4. In **Leads**, filter by company fit, title fit or final outcome. Open a row to see the source fields, fit reasons and exported values. Use **Export qualified CSV** after completion. The download keeps the source column order.

The campaign list belongs to the current browser workspace. A new browser session can create its own campaigns.

## How it works

The React app and Node API are served from the same Express process. PostgreSQL stores the lead records, prompt versions, fit decisions and job checkpoints. The model receives the relevant company or role evidence for each stage. Email and name checks run in code.

- **Import.** Stream the upload to disk, parse records in order and insert in groups of 400. Record malformed rows with their CSV line number. Retain the first occurrence of a normalized valid email.
- **Qualification.** Workers claim campaign batches with PostgreSQL row locks and expiring leases. Each model request has up to 12 distinct inputs. Reuse identical evidence within the campaign and stage. Only company-fit leads reach title scoring.
- **Recovery.** Save model decisions and lead outcomes together. A restarted worker resumes after the lease expires. Stale workers cannot overwrite results after a pause or restart.
- **Finalization.** Drop personal mailboxes unless the provider is the company domain. Compare registrable domains and allow same-label alternatives across public TLDs. Clean names before saving the final rows. The API paginates results and exports in blocks of 400.

Uploads are limited to 64 MiB and 150,000 records for CSV, and 10 MiB for PDFs. Image-only PDFs need OCR before upload. Report counts refer to leads. Several leads at the same company may share a single score.

## Tests

```sh
npm test
SAMPLE_CSV=/path/to/leads.csv SAMPLE_PDF=/path/to/icp.pdf npm test
```

The suite runs the HTTP workflow, worker and SQL against embedded PostgreSQL with a deterministic model. The official sample has 337 records and 49 columns. After 114 blank addresses, 6 malformed addresses and 7 duplicates are removed, 210 leads reach company scoring. The scale test qualifies and exports 10,000 synthetic leads.

[Calibration examples](examples/calibration) include a searchable ICP and 20 labeled synthetic records. Upload the pair to explore the full workflow. With a configured live provider, `npm run eval:fit` compares its verdicts to the labels and reports precision, recall and mismatches. This command consumes model credits.

## Deploy

The repository contains a Dockerfile and Render blueprint. Create a Render Blueprint from the public GitHub repository. Set `DATABASE_URL` and `LLM_API_KEY` in the hosting dashboard. Use HTTPS and the production environment. The health endpoint is `/health`.

The free Render service can sleep while idle. When it wakes, jobs resume from their saved checkpoints. For uninterrupted background processing during evaluation, use an always-on service.

Before submitting, use a fresh browser to confirm the public app accepts both uploads, scores leads with the configured model, and downloads CSV. Submit the public app URL and public GitHub repository URL in the assignment form.

[Render web services](https://render.com/docs/web-services) · [Render free tier](https://render.com/docs/free) · [Neon connections](https://neon.com/docs/connect/connect-from-any-app)
