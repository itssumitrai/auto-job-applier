---
name: job-search
description: Find the jobs at one company that fit the user. Reads every open job on the company's careers site (all result pages), keeps the ones located in the San Francisco Bay Area (or another area the user names), compares each job description with the user's profile in ~/job-apply/, and saves the matching job URLs with their descriptions under ~/job-apply/searches/ for job-apply and resume-tailor to use. Never applies. Use when the user asks which jobs at a company fit them, to search or scan a company's careers page or job board, or to find jobs to apply to at a company.
---

# Find matching jobs at one company

Produces a list of job URLs, each with its saved description, that fit the user's profile. It **never applies** or
opens an application form: hand the result to `job-apply`.
Files: `job-profile` skill's `references/formats.md` (sections "Job searches" and `jd.md`).

**Scripts.** `<scripts>` is `../../scripts/` from this skill's directory (absolute path when calling).
`<scripts>/jobs.py` lists jobs from public job-board APIs (Greenhouse, Lever, Ashby, Workday, SmartRecruiters),
classifies locations and writes `jd.md` files; `--help` shows the commands. Non-zero exit = stop and relay the message,
except exit 4 (`unsupported:`), which means "use the browser" (step 2b).

## Rules

1. **Read-only on the web.** Open listings and job pages only. Never click Apply, sign in, create an account, or
   accept anything beyond declining cookies. CAPTCHA or bot check: stop and tell the user; no workarounds, and don't
   retry a site that refuses scripted requests (403) with other clients.
2. **Judge from the sources.** Match against `profile.md` and the original resume only. A skill the profile doesn't
   show is a gap, not a guess.
3. **Every page.** Follow pagination until the site's own count is reached; report the count you got vs. the site's.
4. **Stay in the area.** Default area is the San Francisco Bay Area (the nine counties). A job counts if any of its
   locations is there. Remote-only roles are listed separately, not matched, unless the user asks.

## Steps

### 1. Set up

1. `<scripts>/init-data-dir.sh`. No `~/job-apply/profile.md` → run `job-profile` set-up first.
2. Read `profile.md` and `applications.md`. Note the **search focus** from the headline and recent titles (function,
   e.g. frontend / full-stack software engineering, and level, e.g. staff–principal with 13 years), plus blockers the
   profile implies (needs sponsorship, no clearance), and the stack it rules out: languages the profile doesn't show
   (e.g. Java / Python / Go for a JavaScript/TypeScript profile) and backend-only work for a frontend profile. Say it in one line; don't ask unless the profile is empty.
3. Folder: `~/job-apply/searches/<company-slug>-<YYYY-MM-DD>/` (add `-2` if it exists). An earlier folder for the same
   company → note it, to mark jobs as new at the end.

### 2. List the jobs

The user gives a company name or a careers URL (maybe with filters already set — keep them).

**a. Job-board API (preferred).** Find the board: a URL given, or a web search for the company's careers page and its
`boards.greenhouse.io/…`, `jobs.lever.co/…`, `jobs.ashbyhq.com/…`, `*.myworkdayjobs.com/…` or
`jobs.smartrecruiters.com/…` link (company sites often embed one: look at the "Apply" link of one posting in the
browser).

```
<scripts>/jobs.py fetch "<board url or ats:board>" <folder>/jobs.json --company "<Company>" [--skip-other]
```

Workday: add `--skip-other` when the area is the Bay Area; it leaves out the board's locations that are clearly
elsewhere (remote ones are still listed). Big Workday boards are listed location by location, because a Workday search
stops at 2000 jobs; relay any `warning:` line (jobs missing) in the report.

**b. Company site (no supported board, or exit 4).** Follow [references/browse-careers.md](references/browse-careers.md)
to collect every listing across all pages in Chrome and write `jobs.json` with `jobs.py import`.

### 3. Keep the area

```
<scripts>/jobs.py filter <folder>/jobs.json <folder>/area.json
```

It prints counts per class and one line per kept job. If the URL's own filters already chose the locations, still
run it (it catches "Remote" or out-of-area extras). Check `unknown` lines by hand (open the posting) and keep the
Bay Area ones. Other areas: the user's named cities stand in for the Bay Area list; judge the printed locations
yourself (`--include other` keeps everything).

**Few or no jobs in the area, many remote** (common for remote-first companies): ask once, showing the counts and a
few likely-fit remote titles, whether to include remote-US roles — when the profile's work arrangement allows
Remote. Yes → rerun `filter` with `--include remote-us` (plus `unknown`), and note "remote-US included at the user's
request" in `results.md`. No → report and stop.

### 4. Screen titles

From the kept lines, drop only jobs that clearly can't fit: a different function (sales, recruiting, finance, legal,
hardware/ASIC, pure data science for a software engineer; for a frontend / full-stack profile also backend,
infrastructure, DevOps/SRE, data-platform and ML roles, and titles naming a language the profile doesn't have), internships/new-grad, or a level two or more steps away
from the focus. When unsure, keep. Drop anything already `submitted` in `applications.md` (same posting URL; ignore
query strings) and mark it "applied". Note how many were dropped and why, in groups.

### 5. Read and match

1. API sources: `<scripts>/jobs.py jds <folder>/area.json <folder>/jds <id> …` for the kept ids. `missing:` lines are
   read in the browser by the matcher (below).
2. Start matcher subagents with the `Agent` tool, `subagent_type: "auto-job-applier:job-matcher"`, `model: "sonnet"`
   (not available → `general-purpose`, `model: "sonnet"`, prompt plus the content of `plugin/agents/job-matcher.md`).
   Up to 10 jobs each, at most 4 at a time, all in one message. Prompt, filled in:

   > Match these jobs against the profile `~/job-apply/profile.md` (resume `<abs path of the default resume>`).
   > Focus: <focus line>. Blockers: <e.g. needs H-1B sponsorship>. Company: <Company>. Write descriptions read
   > from pages to `<abs folder>/jds/`; reading pages: `<abs path of this skill>/references/browse-careers.md`.
   > Jobs (id | title | location | jd file or URL):
   > <one line per job>

3. Merge their result lines. A job whose page couldn't be read stays "unread" with its URL, not dropped.

### 6. Write results and report

Write `<folder>/results.md` (format in formats.md). Matches first, then possible, then a short "not a fit" table with
one reason each, then the title-screen counts. Mark jobs that weren't in the previous search for this company as
**new**.

Tell the user: listed / in area / screened / read / matches / possible, then the match table (role, location, fit
reason, URL). When `job-hunt` runs this skill, stop here; it takes over. Otherwise offer the next step in one
question (or `job-hunt` for all of it): apply to the matches (`job-apply` with
`<folder>/results.md`), include the possible ones, or tailor the resume for some first (`resume-tailor` can reuse the
saved `jds/` file). Close the browser tabs you opened.
