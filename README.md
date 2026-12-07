# auto-job-applier

A local-first assistant that applies to jobs for you with the AI client of your choice (Claude Code, Codex, Gemini
CLI, Cursor, VS Code, LM Studio, …). Your profile and answers stay on your machine, a Chrome extension fills the
forms, and **nothing is submitted until you click "Submit" yourself**.

- **Web app**: your resume and profile, saved answers, a job queue, an inbox for questions, settings.
- **Hub**: a local server (127.0.0.1 only) that the web app, the extension and your AI client talk to.
- **Chrome extension**: reads and fills application forms in your own browser.
- **MCP server and skill**: the tools and instructions your AI client uses to apply.

The design is in [docs/PLAN.md](docs/PLAN.md).

## Requirements

Node 24, pnpm, Chrome, and an AI client that supports MCP.

## Getting started

```bash
pnpm install
pnpm dev
```

`pnpm dev` starts the Hub (port 4319), the web app on Vite with hot reload, and the extension in watch mode. Open
the web app at the URL Vite prints (the first free port from 5173 up). Your data lives in your OS app-data folder (override with `AJA_DATA_DIR`), so restarts keep
everything.

Then, in the web app:

1. **Onboarding**: connect an LLM (any provider, including local models; it's only used to read your resume) and
   upload your resume. Check the result on **Profile**.
2. **Settings → Job preferences**: target titles, locations, remote or not. Used to score jobs found by scanning.
3. **Load the extension in your everyday Chrome** so it applies with your own sign-ins:
   `pnpm --filter @aja/extension build`, then `chrome://extensions` → Developer mode → Load unpacked →
   `apps/extension/.output/chrome-mv3`. Pair it with the code from **Settings → Browser extension**.
   (`pnpm dev` also opens a separate Chrome profile with a live-reloading copy, for working on the extension.)
4. **Settings → Connect your AI client**: pick your client and follow its four steps (connect, load the job-apply
   instructions, check the connection, start).

## Applying to a list of links

1. **Jobs → Add links**: paste links (one per line, or a pasted email or spreadsheet column) or import a .txt,
   .csv or bookmarks file. Tracking parameters are stripped and duplicates detected.
2. Review the outcome of each link, select the jobs you want, and **Queue selected** (or tick "Queue when ready"
   before adding).
3. Ask your AI client: _"Apply to my queued jobs one at a time."_ For each job it opens the page in Chrome, fills it
   from your profile and saved answers, asks you for anything new (and saves the answer), and shows a confirm bar.
   You click to submit.
4. Not watching? Say so, and questions go to the **Inbox**. Answer them there and those jobs return to the queue.

Try **Settings → Dry run** for your first job: forms are filled but never submitted.

## Finding jobs

- **Sources**: paste a company's Greenhouse, Lever or Ashby board link. It's scanned every 12 hours; new jobs are
  scored against your preferences, and strong matches are queued up to your daily cap.
- **LinkedIn**: off by default. Automated reading is against LinkedIn's User Agreement and can get your account
  restricted; read the warning in **Settings → LinkedIn scanning** before turning it on.

## What works today

Greenhouse, Lever and Ashby application forms are handled well. Workday and other systems aren't supported yet, so
some jobs may need finishing by hand. CAPTCHAs and logins are always handed to you.

## Running without dev servers

```bash
pnpm build
pnpm --filter @aja/server start   # web app served by the Hub at http://127.0.0.1:4319
```

Rebuild after pulling changes.

## Development

`pnpm lint && pnpm typecheck && pnpm test` before committing; `pnpm test:e2e` runs the extension end to end. See
[AGENTS.md](AGENTS.md) for conventions and invariants.
