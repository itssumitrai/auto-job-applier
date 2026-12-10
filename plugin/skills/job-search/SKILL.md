---
name: job-search
description: Find the jobs at one company that fit the user. Reads every open job on the company's careers site (all result pages), keeps the ones in the user's search area (from their profile: the area they set, or the commuting area around where they live) and remote ones when their profile allows remote work, compares each job description with the user's profile in ~/job-apply/, and saves the matching job URLs with their descriptions under ~/job-apply/searches/ for job-apply and resume-tailor to use. Never applies. Use when the user asks which jobs at a company fit them, to search or scan a company's careers page or job board, or to find jobs to apply to at a company.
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
4. **The profile sets the area and every filter.** Nothing is assumed: the area is the profile's `Search area`, or
   the commuting area around its City when `Willing to relocate` is No; remote roles count only when `Work
   arrangement` includes Remote; the board's other filters (category, job type) follow the search focus. A job counts
   if any of its locations is in the area. A different area for one search only when the user names it.

## Steps

### 1. Set up

1. `<scripts>/init-data-dir.sh`. No `~/job-apply/profile.md` → run `job-profile` set-up first.
2. Read `profile.md` and `applications.md`. Note the **search focus** from the headline and recent titles (function,
   e.g. frontend / full-stack software engineering, and level, e.g. staff–principal with 13 years), plus blockers the
   profile implies (needs sponsorship, no clearance), and the stack it rules out: languages the profile doesn't show
   (e.g. Java / Python / Go for a JavaScript/TypeScript profile) and backend-only work for a frontend profile. Say it in one line; don't ask unless the profile is empty.
3. **Search area.** `~/job-apply/search-area.json` (formats.md, "Search area") is the area for `jobs.py`. Build
   it, or rebuild it when its `from` no longer matches the profile:
   - `Search area` set → that area. Blank and `Willing to relocate: No` → the commuting area around the profile's
     City (its metro: the main cities and towns, and region-wide names such as "Bay Area"). Relocate Yes or blank, or
     no City → ask once which area(s), and offer to save the answer as `Search area` (`job-profile` rules).
   - Write the place names you know for that area, then show the user its name and a few of the places in one line
     ("Area: San Francisco Bay Area — San Francisco, Oakland, San Jose, … 60 places; from your profile"). Fix it if
     they say so.
   - A user-named area for one search: write `<folder>/search-area.json` instead and use that.

   `<area file>` below is the file in use.

   Remote: `Work arrangement` includes Remote → keep `remote-country` (remote in the profile's country) in step 3.
   Otherwise remote-only roles are listed, not matched.
4. Folder: `~/job-apply/searches/<company-slug>-<YYYY-MM-DD>/` (add `-2` if it exists). An earlier folder for the same
   company → note it, to mark jobs as new at the end.

### 2. List the jobs

The user gives a company name or a careers URL (maybe with filters already set — keep them).

**a. Job-board API (preferred).** Find the board: a URL given, or a web search for the company's careers page and its
`boards.greenhouse.io/…`, `jobs.lever.co/…`, `jobs.ashbyhq.com/…`, `*.myworkdayjobs.com/…` or
`jobs.smartrecruiters.com/…` link (company sites often embed one: look at the "Apply" link of one posting in the
browser).

```
<scripts>/jobs.py fetch "<board url or ats:board>" <folder>/jobs.json --company "<Company>"
```

**Workday: use the board's own filters.** First `<scripts>/jobs.py facets "<board url>" --area-def <area file>`: it
prints each filter value with its count (and each location's class). Pick the values the profile points to, in one
line to the user, e.g. job category Engineering (not Sales, Univ Employment); job type Regular / Management (not
Intern, New College Graduate) — when unsure about a value, include it. Then fetch with them and the area:

```
<scripts>/jobs.py fetch "<board url>" <folder>/jobs.json --company "<Company>" --area --area-def <area file> \
  --facet <param>=<id>[,<id>] …
```

`--area` searches only the board's locations in the area, plus remote ones. Filters already on the user's URL are
kept. Relay any `warning:` line (jobs missing past Workday's 2000 per search: add a filter) in the report. Record
the filters used in `results.md` (`Filters:` line).

**b. Company site (no supported board, or exit 4).** Follow [references/browse-careers.md](references/browse-careers.md)
to collect every listing across all pages in Chrome and write `jobs.json` with `jobs.py import`.

### 3. Keep the area

```
<scripts>/jobs.py filter <folder>/jobs.json <folder>/area.json --area-def <area file> [--include remote-country]
```

`--include remote-country` when the profile allows Remote (step 1). It prints counts per class and one line per kept
job. If the URL's own filters already chose the locations, still run it (it catches "Remote" or out-of-area extras).
Check `unknown` lines by hand (open the posting) and keep the ones in the area. An `other` line that is really in
the area means the area file misses a place: add it to the file and rerun.

**No jobs in the area** and the profile doesn't allow Remote: report the counts (and how many remote roles there
are) and stop.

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
