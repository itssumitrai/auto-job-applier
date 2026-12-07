# Auto Job Applier — Implementation Plan

Status: draft v2 · 2026-12-05

### Decisions log

| #   | Decision                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------- |
| D1  | **Chrome only** (MV3). No Firefox build planned.                                                          |
| D2  | **LLM-agnostic.** Nothing may require a specific vendor. The user connects an LLM of their choice during  |
|     | onboarding (cloud API key or a local model); the MCP server and skill work with any MCP-capable client.   |
| D3  | **Every submission requires explicit user confirmation.** Not a setting — there is no way to turn it off. |
| D4  | **Job boards beyond LinkedIn are deferred.** v1 ships a pluggable connector interface plus the public     |
|     | ATS board feeds; more boards are added later as connectors.                                               |

## 1. Goals

1. **Profile web app** – upload a resume, parse it into structured data, and keep a growing bank of answers to
   job-form questions. Everything is editable at any time; the latest saved value is always what gets used.
2. **MCP server** – exposes the profile, the answer bank, the browser, and the job queue as tools so any MCP-capable
   LLM (Claude Code, Claude Desktop, …) can fill job applications.
3. **Skill** – teaches the LLM the workflow: how to fill a form with the tools, when to ask the user, and how to save
   new answers so the same question is never asked twice.
4. **Browser extension** – the LLM's hands on the page. Reads forms, fills fields, uploads files, clicks through
   multi-step flows. Connected to the MCP server.
5. **Scanner** – discovers jobs (LinkedIn and other sources), resolves the real "apply" URL, scores them against the
   user's preferences, and puts them in a queue that is worked through one by one.

### Non-goals (v1)

- Multi-user / hosted SaaS. This is a **local-first, single-user** app running on the user's machine.
- Solving or bypassing CAPTCHAs, bot checks, or login walls. When one appears, the run pauses and the user handles it.
- Inventing answers. The LLM only uses stored data or answers the user gives it.

## 2. Architecture

```
                 ┌──────────────────────────── local machine (127.0.0.1 only) ───────────────────────────┐
                 │                                                                                         │
 ┌───────────┐   │   ┌──────────────────────────── Hub (apps/server, Node) ─────────────────────────┐     │
 │  Web UI   │◄──┼──►│  REST API (/api)      MCP endpoint (/mcp,           WS bridge (/ws/ext)    │     │
 │ (React)   │   │   │  profile, answers,    Streamable HTTP)              ◄──────────────┐         │     │
 └───────────┘   │   │  jobs, settings          ▲                                         │         │     │
                 │   │        │                 │                                         │         │     │
                 │   │        ▼                 │          Scanner scheduler              │         │     │
                 │   │   packages/core  ◄───────┴──────── (API sources + extension jobs)  │         │     │
                 │   │   (services, Zod schemas, Drizzle)                                 │         │     │
                 │   │        │                                                           │         │     │
                 │   │        ▼                                                           │         │     │
                 │   │   SQLite (WAL) + files/ (resumes, screenshots)                     │         │     │
                 │   └────────────────────────────────────────────────────────────────────┼─────────┘     │
                 │                     ▲                                                  │               │
                 │                     │ HTTP (or stdio shim → HTTP)                      │               │
                 │            ┌────────┴─────────┐                          ┌─────────────┴────────────┐  │
                 │            │  LLM client      │                          │ Chrome extension (MV3)   │  │
                 │            │  Claude Code +   │                          │ service worker ⇄ content │  │
                 │            │  job-apply skill │                          │ scripts on ATS pages     │  │
                 │            └──────────────────┘                          └──────────────────────────┘  │
                 └─────────────────────────────────────────────────────────────────────────────────────────┘
```

### Key decision: one long-running Hub process

The MCP server, the REST API, the extension bridge, and the scanner all live in **one local process** (the Hub).

- **Why:** the extension needs a stable endpoint to connect to. If the MCP server were spawned per LLM session over
  stdio, each session would fight over the WebSocket port and the extension would be disconnected whenever no LLM
  session is running. A single Hub also guarantees every reader (web UI, MCP, extension) sees the same, latest data —
  there are no caches, every tool call reads from SQLite.
- **MCP transport:** Streamable HTTP at `http://127.0.0.1:4319/mcp` with a bearer token. For clients that only speak
  stdio, ship `aja-mcp` (a tiny stdio ⇄ HTTP proxy that also starts the Hub if it is not running).

### Tech stack (one language end to end)

| Concern           | Choice                                                         | Reason                                    |
| ----------------- | -------------------------------------------------------------- | ----------------------------------------- |
| Language          | TypeScript (strict, ESM), Node 24                              | Shared types across all 5 parts           |
| Monorepo          | pnpm workspaces + Turborepo                                    | Already installed; fast cached builds     |
| Hub HTTP          | Fastify + `@fastify/websocket`                                 | Mature, typed, plugin model               |
| MCP               | `@modelcontextprotocol/sdk` (Streamable HTTP + stdio)          | Official SDK                              |
| DB                | SQLite (`better-sqlite3`, WAL) + Drizzle ORM + drizzle-kit     | Local-first, migrations, zero ops         |
| Validation        | Zod (single source of truth → DB types, API, MCP tool schemas) |                                           |
| Web UI            | React + Vite + TanStack Query/Router + shadcn/ui               | Served as static files by the Hub         |
| Extension         | WXT (MV3, Chrome)                                              | HMR, typed messaging                      |
| Resume extraction | `unpdf` (PDF), `mammoth` (DOCX)                                | Pure JS                                   |
| LLM access        | Vercel AI SDK (`ai`) behind our own `packages/llm` interface   | One API over Anthropic, OpenAI, Google,   |
|                   |                                                                | OpenRouter, Ollama, any OpenAI-compatible |
| Tests             | Vitest (unit/integration), Playwright (UI + extension e2e)     |                                           |
| Lint/format       | Biome                                                          | One fast tool                             |

## 3. Repository layout

```
auto-job-applier/
├── AGENTS.md / CLAUDE.md
├── apps/
│   ├── server/          # Hub: Fastify REST, /mcp, /ws/ext, scanner scheduler, serves web build
│   ├── web/             # React SPA (profile editor, answer bank, jobs queue, pending questions, settings)
│   ├── extension/       # WXT MV3 extension (background SW, content scripts, side panel)
│   └── mcp-stdio/       # `aja-mcp` stdio ⇄ HTTP proxy + Hub auto-start
├── packages/
│   ├── core/            # Zod schemas, Drizzle schema + migrations, repositories, domain services
│   ├── llm/             # provider-agnostic LLM client: config, structured output, connection test
│   ├── resume-parser/   # file → text → structured Profile (LLM + heuristic fallback)
│   ├── form-engine/     # field model, field classification, answer matching, option mapping
│   ├── ats-adapters/    # per-ATS knowledge: Greenhouse, Lever, Ashby, Workday, iCIMS, SmartRecruiters, LinkedIn
│   ├── scanner/         # job source connectors + URL resolution + scoring
│   └── protocol/        # typed messages for Hub ⇄ extension WS bridge
├── plugin/              # Claude Code plugin: skill + MCP config (installable)
│   ├── .claude-plugin/plugin.json
│   ├── .mcp.json
│   └── skills/job-apply/SKILL.md (+ references/)
├── fixtures/forms/      # saved ATS form HTML for deterministic e2e tests
└── docs/                # PLAN.md, ADRs, protocol docs
```

## 4. Data model (packages/core)

All tables have `id`, `created_at`, `updated_at`. Every write to profile/answers also writes a row to
`change_log` (entity, field, old, new, source = `web|mcp|resume_import`) so the user can see and undo what the LLM
changed.

| Table                                                     | Purpose / key columns                                                                                    |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `profile`                                                 | Singleton. Name parts, preferred name, pronouns, email, phone, address, links (LinkedIn, GitHub, site),  |
|                                                           | headline, summary, work authorization (per country), sponsorship needed, notice period, salary           |
|                                                           | expectations, relocation, start date                                                                     |
| `experience`                                              | company, title, location, start/end, current, description, highlights[]                                  |
| `education`                                               | school, degree, field, start/end, GPA (optional)                                                         |
| `skills`                                                  | name, category, years, level                                                                             |
| `projects`, `certifications`, `languages`, `publications` |
| `eeo`                                                     | Opt-in voluntary disclosures (gender, ethnicity, veteran, disability). Default: "decline to answer"      |
| `documents`                                               | kind (`resume`, `cover_letter`, `transcript`, `other`), file path, mime, sha256, is_default, parsed_text |
| `answers`                                                 | The question bank: `question` (as seen), `normalized_key`, `canonical_key` (e.g. `work_auth.us`),        |
|                                                           | `answer`, `answer_type` (text/bool/number/date/choice/multi), `scope` (`global`/`company`/`job`),        |
|                                                           | `scope_ref`, `tags[]`, `source`, `use_count`, `last_used_at`                                             |
| `pending_questions`                                       | Unanswered questions raised during unattended runs: question, field type, options[], job_id, status      |
| `jobs`                                                    | source, external_id, title, company, location, remote, salary, description, `listing_url`, `apply_url`,  |
|                                                           | `ats` (detected), score, status (`discovered → queued → in_progress → needs_input → submitted`           |
|                                                           | / `skipped` / `failed` / `duplicate`), dedupe hash (company + normalized title + location)               |
| `applications`                                            | job_id, started/finished, status, filled_fields JSON (field → value → source), screenshots[], notes      |
| `scan_sources`                                            | type (`linkedin_search`, `greenhouse_board`, `lever_board`, `ashby_board`, `workday`, `hn_hiring`,       |
|                                                           | `rss`), config JSON, schedule, last_run_at                                                               |
| `preferences`                                             | target titles, keywords, exclude keywords/companies, locations, remote policy, min salary, seniority,    |
|                                                           | daily application cap                                                                                    |
| `llm_connections`                                         | provider, base URL, model, key reference (secret itself in the OS keychain), capabilities detected       |
|                                                           | (structured output, tool calling), last test result; one marked default                                  |
| `settings`                                                | Hub token, `dry_run`, pacing delays. (Submit confirmation is not a setting — it is always on.)           |
| `change_log`                                              | audit trail described above                                                                              |

**"Latest data always" guarantee:** no layer caches profile or answers. MCP tools and the extension read through
`core` services on every call; the web UI uses TanStack Query with invalidation on mutations plus a Hub
server-sent-events channel so an edit made by the LLM shows up live in the open web UI (and vice versa).

## 5. Components in detail

### 5.0 LLM connection (`packages/llm`)

The app uses an LLM in two places: **inside the Hub** (resume parsing, job scoring, optional unattended runner)
and **outside the Hub** (whatever MCP client the user chats with). These are independent — the user can parse
with a local Ollama model and apply with Claude Code, Codex, Cursor, or anything else that speaks MCP.

- **Onboarding step 1 is "Connect an LLM"**, before resume upload. Options:
  - Cloud provider: Anthropic, OpenAI, Google, OpenRouter — pick provider, paste key, pick model.
  - Local: Ollama / LM Studio / any OpenAI-compatible base URL — no key, fully offline.
  - **Skip — use my MCP client instead:** no in-app LLM. Parsing goes through the MCP path below.
- **"Test connection"** sends a tiny structured-output request and records which capabilities work (JSON schema
  output, tool calling). Weaker models fall back to "JSON mode + Zod validate + one repair retry".
- `packages/llm` exposes only our interface (`generateObject(schema, prompt)`, `generateText`, `runAgent(tools)`),
  so no vendor SDK is imported anywhere else. Adding a provider means adding an adapter there.
- The connection can be changed any time in Settings; the default connection is read per request (no caching).

### 5.1 Resume ingestion (`packages/resume-parser`)

1. Upload (PDF/DOCX, ≤10 MB) → store in `files/resumes/<sha256>.<ext>`, row in `documents`.
2. Extract text (`unpdf` / `mammoth`); keep it in `documents.parsed_text`.
3. Structure it with the connected LLM via `llm.generateObject` and the Zod-derived `Profile` schema → validated.
   - **No in-app LLM:** the web UI shows "Open your MCP client and say _import my resume_". The MCP tool
     `resume_get_unparsed` returns the text and schema; `profile_import` accepts the structured result, which then
     lands in the same review screen.
   - Heuristic fallback for email/phone/links via regex so something useful always lands.
4. **Review screen (diff view):** parsed values vs. current values, per-field accept/reject. Never silently
   overwrite manual edits — fields edited manually are flagged `locked` and only replaced on explicit accept.
5. Seed the answer bank with derived canonical answers (e.g. years of experience per skill, current company).

### 5.2 Web app (`apps/web`)

Pages:

- **Onboarding** – connect an LLM (or skip) → upload resume → review parsed data → "common questions" wizard (work authorization, sponsorship,
  salary, notice, relocation, remote preference, EEO opt-in, how-did-you-hear default).
- **Profile** – sectioned editor for every table above; inline validation from shared Zod schemas.
- **Answer bank** – searchable list; edit/merge duplicates; set scope (global vs. one company); see usage history.
- **Pending questions** – inbox of questions the LLM couldn't answer during unattended runs. Answering one saves it
  to the bank and re-queues the blocked job.
- **Documents** – resumes (choose default), cover-letter templates.
- **Jobs** – queue table (filters, score, status, priority, bulk skip/approve/reorder), **"Add links"** for single or
  bulk link import with a review table (5.8.1), job detail with the application log and screenshots of each step.
- **Scanner** – configure sources, preferences, schedule; "run now".
- **Settings** – LLM connections (add/test/set default), Hub token / extension pairing, MCP client setup snippets
  (Claude Code, Claude Desktop, Codex, Cursor, generic), dry-run, pacing, export/import (JSON backup).

### 5.3 Hub (`apps/server`)

- Binds **127.0.0.1 only**. Port `4319` (configurable).
- Auth: random token generated on first run. Web UI gets it via same-origin cookie; MCP clients via
  `Authorization: Bearer`; extension via a one-time pairing code shown in the web UI.
- Modules: `api/` (REST routes per resource), `mcp/` (tool registrations), `bridge/` (WS sessions, request/response
  correlation with timeouts), `scanner/` (scheduler using `croner`), `events/` (SSE).
- Started with `pnpm dev` in development; `npx auto-job-applier` (or a launchd agent on macOS) for daily use.

### 5.4 MCP server (`apps/server/src/mcp`)

Tools are thin wrappers over `core` services and the bridge. Inputs/outputs are Zod schemas. Outputs are compact
JSON (token-frugal) with a short text summary.

**Profile & answers**

| Tool                                                                   | Description                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------- |
| `profile_get(sections?)`                                               | Current profile (all or selected sections)                    |
| `profile_update(patch, reason)`                                        | Apply a user-confirmed change; logged with `source=mcp`       |
| `answers_search(question, options?, field_type?, company?)`            | Ranked matches with confidence + suggested option mapping     |
| `answers_save(question, answer, answer_type, scope?, company?, tags?)` | Save a new/updated answer                                     |
| `questions_defer(job_id, question, field_type, options?)`              | Create a pending question for the web inbox (unattended mode) |
| `documents_list()` / `document_select(job_id?)`                        | Which resume/cover letter to use                              |
| `resume_get_unparsed()` / `profile_import(data)`                       | No-API-key parsing path                                       |

**Browser (via extension)**

| Tool                                         | Description                                                                       |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| `browser_status()`                           | Is the extension connected; which tabs are controlled                             |
| `browser_open(url)` → `tab_id`               | Open a controlled tab                                                             |
| `page_read(tab_id)`                          | Readable text of the page (job description, confirmation messages)                |
| `form_snapshot(tab_id)`                      | Structured form model: fields (id, label, type, required, options, current value, |
|                                              | error), step indicator, buttons, detected ATS, blockers (`captcha`, `login`, …)   |
| `form_autofill(tab_id)`                      | Deterministic fill of everything matchable from profile + answer bank;            |
|                                              | returns `filled[]` and `unresolved[]` (fields needing the LLM / user)             |
| `form_fill(tab_id, fills[])`                 | Fill specific fields `{field_id, value}`; returns per-field result + validation   |
| `form_upload(tab_id, field_id, document_id)` | Attach a stored file to a file input                                              |
| `page_click(tab_id, element_id)`             | Click Next/Continue/Add-another etc.                                              |
| `page_screenshot(tab_id)`                    | PNG of the viewport (for verification and the application log)                    |
| `form_submit(tab_id, job_id)`                | Request final submit. **Always** shows a confirm bar in the extension (summary of |
|                                              | filled values + screenshot) and waits for the user's click; returns `confirmed`,  |
|                                              | `rejected` (with the user's note), or `timeout`. No-op in dry-run mode.           |

**Jobs & queue**

| Tool                                      | Description                                                                 |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `jobs_list(filters)`                      | Browse discovered jobs                                                      |
| `jobs_add(urls[], label?, priority?)`     | Add one or many job links (same pipeline as the web bulk import, see 5.8.1) |
| `jobs_import_status(batch_id)`            | Progress and per-link results of a bulk import                              |
| `queue_next()`                            | Claim the next queued job (atomically sets `in_progress`)                   |
| `application_log(job_id, status, notes?)` | Record outcome: `submitted`, `needs_input`, `skipped`, `failed`             |
| `scan_run(source_id?)`                    | Trigger a scan                                                              |
| `cover_letter_context(job_id)`            | JD + relevant profile excerpts for writing a tailored cover letter          |

MCP **resources** (read-only, cheap context): `profile://summary`, `answers://index`, `job://{id}`.
MCP **prompts**: `apply-to-job`, `work-the-queue` (mirrors the skill for clients without skills).
MCP **server `instructions`** (sent at initialize): a condensed version of the skill's rules, so even a client that
supports neither skills nor prompts gets the "never fabricate / ask the user / save the answer" behaviour.

The submit confirmation is enforced **in the Hub and extension**, not by the skill or the LLM — no tool sequence can
submit without the user's click.

### 5.5 Form engine (`packages/form-engine`, used by Hub and extension)

- **Field model:** `{id, frame_id, label, aria_label, placeholder, name, type, required, options[], section,
  current_value}`. The label resolver handles `<label for>`, wrapping labels, `aria-labelledby`, nearby text, fieldset
  legends, and ATS-specific markup.
- **Classification:** map each field to a canonical key (`first_name`, `email`, `work_auth.us`,
  `sponsorship_required`, `salary_expectation`, `linkedin_url`, `eeo.gender`, …) using: ATS adapter rules →
  autocomplete/name attributes → normalized-label dictionary (synonyms) → fuzzy match. Unclassified fields are
  `unresolved` and go to the LLM.
- **Answer matching:** canonical key lookup → exact `normalized_key` → trigram similarity against the bank
  (threshold; below it → unresolved). Later: local embeddings (e.g. `fastembed`) if fuzzy matching proves weak.
- **Option mapping:** stored "Yes, I am authorized" → page option "Yes" via synonyms; ambiguous → LLM decides.
- Pure functions, heavily unit-tested with a corpus of real labels collected from fixtures.

### 5.6 Browser extension (`apps/extension`)

- **Background service worker:** maintains the WebSocket to the Hub (auto-reconnect with backoff; an open
  WebSocket keeps an MV3 worker alive on Chrome ≥116, plus an alarm heartbeat), routes commands to tabs, manages
  "controlled tabs".
- **Content script** (`all_frames: true` — Workday/iCIMS use iframes): builds the snapshot, tags elements with
  stable `data-aja-id`, walks open shadow roots.
- **Filling that sticks on React/Angular/Vue forms:** use the native value setter
  (`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set`) then dispatch `input`/`change`/`blur`;
  custom comboboxes (react-select, Workday dropdowns) are driven by click → type → choose option, implemented per
  widget in `ats-adapters`. File inputs via `DataTransfer`. Small human-like delays between actions.
- **Confirm bar (built):** the submit review is an in-page bar in a _closed_ shadow root that only accepts trusted
  clicks; page scripts can't reach it and the safe button has focus. The extension presses the site's submit button
  only after that click. Popup: pairing and connection status.
- **Side panel (later):** current job, live log of actions, "Pause / Resume / Take over".
- **Blocker detection:** CAPTCHA iframes (reCAPTCHA/hCaptcha/Turnstile), login pages, "account required" pages →
  report as blockers; the run pauses and the user is notified. The extension never attempts to solve them.
- **Permissions (built):** `tabs`, `scripting`, `storage`, `alarms` and `<all_urls>` host access, because applications
  live on arbitrary company domains. The content script is registered at runtime and injected only into tabs the Hub
  drives; nothing runs on pages the user browses. Revisit `optional_host_permissions` for a Web Store listing.

### 5.7 ATS adapters (`packages/ats-adapters`)

One module per ATS: URL/DOM detection, field selector overrides, custom widget drivers, multi-step navigation
(where the Next button is, how errors render), and the success-page signature. Order of implementation by
coverage/difficulty: **Greenhouse → Lever → Ashby → SmartRecruiters → Workday → iCIMS → LinkedIn Easy Apply**.
A generic adapter handles unknown sites using the form engine alone.

**Status:** so far the generic engine covers Greenhouse (job-boards), Lever and Ashby, verified against captured
real pages in `fixtures/forms/`. Their quirks turned out to be widget patterns rather than per-site rules:

- upload labels sit on the surrounding group, not on the "Attach" button;
- group questions are found from the options' common ancestor;
- checkboxes are named after their option;
- Yes/No answers are button pairs;
- dropdowns only show their options once opened.

These live in the extension's snapshot and fill code. `packages/ats-adapters` gets created when a site needs truly
site-specific behaviour (Workday is the expected first).

### 5.8 Scanner (`packages/scanner`)

**Connectors**

Every source implements one `JobSourceConnector` interface (`list(board, fetch) → BoardJob[]`, already normalized),
registered by type in `connectors`, so new boards are additive. v1 connectors:

| Source                     | Method                                                                        |
| -------------------------- | ----------------------------------------------------------------------------- |
| LinkedIn                   | **Via the extension in the user's own logged-in browser**: open the user's    |
|                            | saved search URL, read result cards page by page, slow pacing, hard daily cap |
| Greenhouse / Lever / Ashby | Public job-board JSON APIs per company (user maintains a company watchlist)   |
| Manual links               | Single or bulk links added in the web UI (see 5.8.1), via the LLM, or from    |
|                            | the extension's "Add this page" button                                        |

**As built (Phase 4):** Greenhouse/Lever/Ashby board scans run in the Hub on a 15-minute tick; each source has its own
interval (default 12 h). A scan skips known postings, scores the rest with `scoreJob` (rules: title, keywords,
location/remote, seniority; exclusions rule a job out), keeps scores ≥ 40 as `discovered`, and queues ≥ 70 up to the
daily cap. Without preferences everything is kept for review and nothing is queued. Sources are managed on the
**Sources** page (paste a board or posting link) or with `scan_source_add`.

**LinkedIn as built:** opt-in via Settings → LinkedIn scanning (off by default, with the risk spelled out). A
`linkedin_search` source is a saved search URL. Scans run only while the extension is connected (otherwise they wait
without counting as a run), at most every 12 h, reading 1–5 result pages per scan (setting, default 2) in background
tabs with 2–4 s and 6–15 s pauses. The extension's `job_cards` command scrolls the virtualized list so cards render
and reads them; it clicks nothing. Apply URLs are resolved lazily per job with `job_resolve_apply` (protocol
`apply_target`): the company apply URL embedded in the page, the signed-out offsite link, Easy Apply, or as a last
resort clicking the external Apply button and reading the tab it opens. Fixtures are synthetic (`fixtures/pages`).

Deferred (D4): Workday tenants, HN "Who is hiring", RSS, Indeed, Wellfound, Dice, regional boards.

**LinkedIn caveat:** automated scraping is against LinkedIn's User Agreement and can get the account restricted.
Mitigations: run only on explicit user action or a low-frequency schedule, human-paced, read-only on pages the user
could open themselves, low caps, easy kill switch. Prefer the ATS APIs above wherever the company is known — they
are sanctioned and far more reliable. Treat LinkedIn as optional and off by default.

**Pipeline:** fetch → normalize to `jobs` → dedupe (hash + fuzzy title) → **resolve apply URL** (LinkedIn "Apply"
button → external ATS URL; Easy Apply flagged as `ats=linkedin`) → detect ATS from URL → **score** (rules on
title/keywords/location/salary/excludes; optional LLM score with reason) → status `queued` if above threshold and
under the daily cap, else `discovered` for manual review.

### 5.8.1 Manual & bulk links

Many users already have a list of jobs they want. The web UI makes that a first-class way to fill the queue.

**Input (Jobs → "Add links")**

- **Single link** field for quick adds.
- **Bulk paste:** a textarea that accepts any text — one URL per line, comma-separated, or a pasted email/spreadsheet
  column. URLs are extracted with a regex, so surrounding text is ignored.
- **File import:** `.txt`, `.csv` (picks the URL column; optional `title`, `company`, `notes`, `priority` columns),
  or a browser bookmarks HTML export.
- Optional **batch label** (e.g. "Referrals – Dec") and **priority** applied to everything in the import.
- Extension popup: **"Add this page to queue"** for the job the user is currently looking at.

**Processing pipeline** (runs in the Hub as a background batch; progress streamed to the UI over SSE)

1. **Normalize:** trim, force https, strip tracking params (`utm_*`, `gh_src`, `lever-source`, `trk`, `refId`…),
   canonicalize known ATS URL shapes (e.g. Greenhouse embed URL → canonical job URL, LinkedIn `/jobs/view/<id>`).
2. **Deduplicate** within the batch and against existing `jobs` (by canonical URL, then by
   company + title + location hash). Duplicates are shown, not silently dropped.
3. **Classify** each link:
   - _Job posting on a known ATS_ → ATS detected from URL.
   - _Company job board_ (e.g. `boards.greenhouse.io/acme`) → offer "add as a scan source" instead of a job.
   - _LinkedIn job_ → resolve the external apply URL via the extension, or mark as Easy Apply.
   - _Unknown site_ → generic.
   - _Not a job_ / unreachable → flagged with the reason.
4. **Enrich:** title, company, location, description.
   - Known ATS → its public JSON API (fast, reliable).
   - Otherwise → Hub fetches the page and reads JSON-LD `JobPosting` / OpenGraph metadata.
   - JS-only or login-gated pages → queued for the extension to read in a background tab, rate limited.
   - Description optionally summarized/scored with the connected LLM.
5. **Score** against preferences like scanned jobs, but manual links are **never auto-skipped** — a low score only
   shows a warning, since the user chose them deliberately.

**Review table** (before anything is queued): one row per link with status chip (`ready`, `duplicate`,
`needs browser`, `job board`, `invalid`, `closed`), detected ATS, title/company (editable inline), score.
Actions: queue selected, remove, retry failed, convert to scan source. Imports can also be set to "queue
automatically when ready" to skip review.

**Data:** `jobs.source = 'manual'`, plus `import_batches` table (label, created_at, counts by status) and
`jobs.import_batch_id`, `jobs.priority`, `jobs.user_notes`. `queue_next()` orders by priority, then score, then age.

**MCP:** `jobs_add(urls[], label?, priority?)` runs the same pipeline, so the user can also say "apply to these 12
links" in their LLM client; `jobs_import_status(batch_id)` reports progress.

### 5.9 Skill (`plugin/skills/job-apply/SKILL.md`)

The skill is written once, in the open `SKILL.md` format, and distributed three ways so any LLM client can use it:

1. **Skill-aware clients** (Claude Code, and others that read `SKILL.md`): a plugin that bundles the skill and
   registers the MCP server — one install step.
2. **MCP-only clients:** the same content served as the `apply-to-job` / `work-the-queue` MCP prompts, plus the
   condensed rules in the server `instructions`.
3. **Anything else:** `plugin/skills/job-apply/SKILL.md` is plain Markdown that can be pasted into a system prompt
   or `AGENTS.md`; the web UI has a "copy instructions" button.

The Hub serves `SKILL.md` itself as the `job-apply-guide` prompt (no build step), and a test checks that the
server instructions and the skill state the same core rules, so they never drift. The skill must not rely on
client-specific features (e.g. a particular "ask user" tool) — asking the user means writing a question in chat.

Contents:

1. **Preconditions:** `browser_status` connected; profile completeness check (warn on missing essentials).
2. **Single application loop:**
   `browser_open` → `page_read` (keep JD for context) → `form_snapshot` → handle blockers → `form_autofill` →
   for each `unresolved` field: `answers_search` → if confident, use it; otherwise **ask the user** (batch related
   questions into one message), then `answers_save` with the right scope → `form_fill` → `form_upload` resume →
   `form_snapshot` again to verify values and catch validation errors → `page_click` Next → repeat per step →
   review summary → `form_submit` (waits for the user's confirm click) → `page_screenshot` → `application_log`.
   If the user rejects, read their note, fix the fields, and request submit again.
3. **Queue mode:** `queue_next` until empty or cap reached. Each job is filled and then waits at the confirm bar;
   the user confirms in the side panel and the loop moves on. In **unattended** mode, unknown questions →
   `questions_defer` + `application_log(needs_input)` + move on; never guess.
4. **Rules:** never fabricate facts; never alter facts to "fit" a JD; free-text answers may be _written_ from profile
   facts (e.g. "Why this company?") but are shown to the user before saving as reusable answers; use the latest
   data (always call tools, don't rely on earlier turns); every submit needs the user's confirmation; stop on blockers;
   sensitive fields (SSN, DOB, bank details) are never stored and always asked for each time or skipped.
5. **Scope guidance for saving answers:** generic facts → `global`; company-specific ("Why X?") → `company`.
6. `references/` with per-ATS quirks and worked examples of tricky fields.

## 6. Execution phases

Each phase ends with a demoable result and its tests green in CI.

### Phase 0 — Foundation (≈2 days)

- pnpm workspace, Turborepo, TS strict base config, Biome, Vitest, GitHub Actions (lint, typecheck, test).
- `packages/core`: Zod schemas, Drizzle schema, first migration, repositories, `change_log`.
- `apps/server` skeleton: Fastify, health route, token auth, SSE.
- ADRs: 001 single Hub process, 002 SQLite + Drizzle, 003 Streamable HTTP MCP.
- **Done when:** `pnpm dev` starts the Hub; `pnpm test` runs core tests against an in-memory DB.

### Phase 1 — Profile & resume (≈1 week)

- REST API for all profile entities, documents, answers, preferences, settings.
- `resume-parser` with LLM + no-key fallback; diff review screen.
- `packages/llm` with adapters for at least Anthropic, OpenAI, and Ollama (OpenAI-compatible); connection test.
- Web UI: onboarding (connect LLM → upload → review), profile editor, answer bank, documents, settings.
- **Done when:** upload a real resume → reviewed profile saved → edits reflected immediately via API; the same
  resume parses with a cloud model and with a local Ollama model.

### Phase 2 — MCP server (data tools) + skill v0 (≈3 days)

- `/mcp` endpoint with profile/answers/documents tools, resources, prompts; `aja-mcp` stdio proxy.
- Plugin packaging (`plugin.json`, `.mcp.json`), skill draft, generated MCP prompts + server instructions.
- `resume_get_unparsed` / `profile_import` path for users who skipped the in-app LLM.
- **Done when:** in at least two different MCP clients (e.g. Claude Code and Codex or Cursor), "what's my work
  authorization?" and "save that my notice period is 2 weeks" work, and the change appears live in the web UI.

### Phase 3 — Extension + form engine (≈2 weeks, the hardest part)

- WS bridge + `protocol` package; pairing flow.
- Content script snapshot, filling (native setter + events), file upload, click, screenshot, blockers.
- `form-engine` classification/matching; Greenhouse + Lever + Ashby adapters; generic adapter.
- Browser tools + `form_autofill` in MCP; side panel with the mandatory submit confirm bar.
- Fixtures: saved HTML of each supported ATS; Playwright e2e loads the unpacked extension against fixtures.
- **Done when:** an MCP client fills a Greenhouse fixture end to end, asks about one unknown question, saves the
  answer, submits only after the confirm click, and the second run doesn't ask again. An e2e test proves
  `form_submit` cannot submit without the click.

### Phase 4 — Jobs queue + scanner (≈1.5 weeks)

- `jobs`/`applications` services, queue tools, application log + screenshots in UI.
- **Manual & bulk links first** (5.8.1): Add-links UI, paste/CSV/bookmarks import, normalize → dedupe → classify →
  enrich → review table, `jobs_add` MCP tool. This makes the queue usable before any scanner exists.
- `JobSourceConnector` interface; connectors: Greenhouse/Lever/Ashby boards; scheduler; scoring; dedupe.
- LinkedIn search connector via extension (opt-in), apply-URL resolution.
- Pending-questions inbox and `needs_input` → re-queue loop.
- **Done when:** pasting 20 mixed links (duplicates, tracking params, a board URL, a dead link) yields a correct
  review table; a scan populates the queue; and `work-the-queue` applies to N fixture jobs one by one, deferring
  unknown questions to the inbox in unattended mode.

### Phase 5 — Harder ATSs & robustness (ongoing)

- Workday (accounts, multi-page, custom widgets), SmartRecruiters, iCIMS, LinkedIn Easy Apply.
- Retry/resume a half-filled application after a crash; per-ATS success detection; daily caps; metrics page
  (applied/day, success rate per ATS, top unanswered questions).
- Optional: built-in queue runner using `llm.runAgent` with the user's connected LLM and the same MCP tools, so the
  queue can be worked without an external MCP client. Submissions still stop at the confirm bar.
- Additional job-board connectors as needed (D4).

### Phase 6 — Polish & distribution

- `npx auto-job-applier` installer: creates data dir, starts Hub, opens web UI, prints MCP setup for common clients.
- Chrome Web Store (unlisted) or load-unpacked instructions.
- Backup/export, data wipe, docs site.

## 7. Testing strategy

| Layer          | What                                                                                |
| -------------- | ----------------------------------------------------------------------------------- |
| Unit           | form-engine classification/matching (label corpus), option mapping, scoring, dedupe |
| Integration    | core services on in-memory SQLite; REST routes via `fastify.inject`; MCP tools via  |
|                | the SDK's in-memory client transport                                                |
| Extension e2e  | Playwright + unpacked extension against `fixtures/forms/*` served locally           |
| Resume parsing | Golden-file tests on a set of anonymized resumes; LLM calls recorded/mocked         |
| Skill          | Scripted transcripts: run Claude Code headless against fixtures, assert outcomes    |

Never run tests against live job sites; capture new fixtures instead (`pnpm fixtures:capture <url>` saves sanitized
HTML).

## 8. Security & privacy

- Everything local; Hub on loopback only; token auth on every surface; CORS restricted to the extension origin and
  the web UI.
- PII at rest in the user's data dir (`~/Library/Application Support/auto-job-applier` on macOS); API keys in the OS
  keychain (`keytar` or equivalent). Optional SQLCipher encryption later.
- No SSN/DOB/bank data stored. EEO data opt-in.
- `change_log` makes every LLM-made change visible and revertible.
- Every submit requires the user's click in the extension (D3); dry-run mode for trying new ATS adapters.
- LLM API keys never leave the Hub except to the provider the user chose; extension and MCP clients never see them.

## 9. Risks

| Risk                                        | Mitigation                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| ATS DOM changes break adapters              | Generic adapter fallback + LLM handles unresolved fields; fixture tests |
| LinkedIn account restriction                | Opt-in, low caps, human pacing, prefer ATS APIs                         |
| CAPTCHAs / bot checks                       | Detect and hand off to the user; never bypass                           |
| Low-quality mass applications               | Scoring threshold, daily cap, review queue before applying              |
| LLM fabricating answers                     | Skill rules + only `answers_*`/`profile_*` as sources + user prompts    |
| MV3 worker suspension drops the bridge      | WebSocket keepalive + alarms + Hub-side request timeouts and retries    |
| Weak/local models mis-parse or misuse tools | Capability test at connect time, Zod validation + repair retry, review  |
|                                             | screen before saving, deterministic `form_autofill` does most filling   |

## 10. Open questions

- Which job boards to add after LinkedIn + ATS feeds (D4) — decide once v1 is in use.
