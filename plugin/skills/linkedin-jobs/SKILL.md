---
name: linkedin-jobs
description: Open LinkedIn Jobs in the user's own signed-in Chrome, go through every job listing (all result pages) at a human pace, and find each job's own URL — the company's posting link behind LinkedIn's "Apply" button, or the LinkedIn listing for Easy Apply jobs. Saves the list under ~/job-apply/searches/ and can then match it against the profile (as job-search does) for job-apply. Never applies, saves or dismisses anything on LinkedIn. Use when the user asks to get jobs or job links from LinkedIn, scan their LinkedIn job recommendations or a LinkedIn job search, or find jobs on LinkedIn.
---

# Job URLs from LinkedIn Jobs

Reads LinkedIn's job listings in the user's Chrome (their own LinkedIn sign-in) and produces one row per job: title,
company, location, **job URL** (the company's posting; for Easy Apply jobs, the LinkedIn listing) and the LinkedIn
listing URL. It **never applies**: hand the result to `job-apply` (or match it first, step 5).
Files: `job-profile` skill's `references/formats.md` (sections "Job searches" and `jd.md`).
**Scripts.** `<scripts>` is `../../scripts/` from this skill's directory (absolute path when calling).

## Rules

1. **Human pace, one tab.** Everything runs in one tab, one page load at a time, at the pace built into
   [references/collect.js](references/collect.js) (6–12 s per results page, 5–10 s per job page). Don't speed it
   up, run it in more than one tab, or start matcher subagents on LinkedIn pages in parallel.
2. **Read-only.** Never click Apply, Easy Apply, Save, Dismiss, Follow or anything that changes the account. Decline
   optional cookies only.
3. **Stop at any check.** Not signed in, a sign-in wall, CAPTCHA, "unusual activity" / checkpoint page or HTTP 429:
   stop and tell the user. Never sign in for them or work around it. What was collected stays saved (in the page's
   local storage) and the next run carries on from there.

## Steps

### 1. Set up

1. `<scripts>/init-data-dir.sh`.
2. Folder: `~/job-apply/searches/linkedin-<YYYY-MM-DD>/` (add `-2` if it exists). An earlier `linkedin-*` folder →
   note it, to mark jobs as new at the end.

### 2. Open the listings

Load the Chrome tools in one `ToolSearch` call:
`select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__find,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__tabs_close_mcp`.
Call `tabs_context_mcp` once, create a tab and work only there.

- The user gave a LinkedIn jobs search URL (`linkedin.com/jobs/search-results/…` or `/jobs/search/…`): open it as
  given, filters and all.
- Otherwise open `https://www.linkedin.com/jobs/`. Not signed in → rule 3. The first section is "Jobs based on your
  preferences" (the user's LinkedIn job preferences): `find` its "Show all" link and click it. If the user asked for
  something else (e.g. "staff frontend jobs in Seattle"), type it into LinkedIn's own job search box instead.

Wait for the list; say in one line what it is ("Jobs based on your preferences — 99+ results"). Note the tab's URL as
the search URL.

### 3. Collect every listing

1. Read `references/collect.js` and run it with `javascript_tool`, the file's text prefixed with
   `window.__liFresh = true;` for a new run (leave it off to resume a stopped run). It returns at once and keeps
   going in the page: it reads each results page, reads each job's page for its posting link, then clicks "Next",
   until no page is left (LinkedIn shows at most about 40 pages). About 8 s per job: tell the user roughly how long.
2. Poll with `javascript_tool` (each call waits 30 s, under the tool's ~45 s limit):

   ```js
   await new Promise(r => setTimeout(r, 30000));
   const s = window.__li, js = s.order.map(i => s.jobs[i]);
   ({ status: s.status, note: s.note, page: s.page, total: s.total, listed: js.length,
      read: js.filter(j => j.read).length, easy_apply: js.filter(j => j.easy_apply).length });
   ```

   Give the user a one-line progress update every few polls. `status`: `running` → keep polling; `done` → step 4;
   `blocked` → rule 3, then save what's there (step 4) and say a later run resumes; `error` → relay the note, save
   what's there. The page reloaded or the tab closed (`window.__li` undefined) → open the search URL again and run
   the script without the prefix: it resumes from local storage.

### 4. Save

Return the rows in chunks that fit a tool result (cut at ~800 characters: 4 rows), all calls in one message:

```js
const s = window.__li;
s.order.map(i => s.jobs[i]).filter(j => !j.applied).slice(0, 4)
  .map(j => [j.title, j.location, j.job_url || `https://www.linkedin.com/jobs/view/${j.id}/`, j.company,
             `https://www.linkedin.com/jobs/view/${j.id}/`].join('\t')).join('\n');
```

(`.slice(4, 8)`, … until all are back; a row cut off → fetch it again alone.) A chunk that comes back blocked by the tool → return those rows with
`new URL(j.job_url).origin + new URL(j.job_url).pathname` and mark them to check. Pipe all rows into

```
<scripts>/jobs.py import <folder>/jobs.json --company LinkedIn --source "<search URL>"
```

Then clear the page's copy: `localStorage.removeItem('auto-job-applier:linkedin')`, and close the tab.

Tell the user: listed / job URLs found / Easy Apply / already applied (skipped), then a table of the jobs (role,
company, location, job URL). Links through a job-ad redirect (e.g. `click.appcast.io`, `dsp.prng.co`) are kept as is:
they open the company's posting.

### 5. Match (when the user wants it)

Offer in one question: match these against the profile, apply to some (`job-apply` with their job URLs), or stop.
To match, follow `job-search` steps 1.2–1.3 (focus and area) and 3–6 with this folder (`job-search` skill,
`SKILL.md`), with these changes:

- Title screening also drops companies the user rules out and jobs already `submitted` in `applications.md`.
- The matcher reads each job from its **job URL** (the company's site). Give Easy Apply jobs (LinkedIn URLs) to one
  matcher at a time, never in parallel with another on LinkedIn, and tell it to wait 5–10 s between LinkedIn pages.
- `results.md` title: `# Job search: LinkedIn — <list name>`; Role column `<Role> — <Company>`.
