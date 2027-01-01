# auto-job-applier

A Claude Code plugin with six skills that apply to jobs for you, in your own Chrome, from a profile stored on your
machine. **Nothing is submitted until you say yes** for that job.

- **`job-profile`**: imports your resume, asks the questions applications need (work authorization, sponsorship,
  salary, notice period, …), saves it all to `~/job-apply/`, and edits it whenever you ask.
- **`job-hunt`**: all of it for one company. It finds the jobs that fit, asks you which to pursue and about
  anything unclear in their descriptions, checks whether your resume would pass each one's screening, tailors it
  where that helps (you review every change right in the terminal), then applies with the right resume for each job.
- **`job-search`**: give it a company (or its careers page, filters and all). It reads every open job on every
  results page (using the board's own filters where it has them), keeps the ones in your search area — set in your
  profile, or the commuting area around where you live — plus remote ones if your profile allows remote, compares each description with your profile, and saves
  the matching job links with their descriptions for `job-apply`. It never applies by itself.
- **`linkedin-jobs`**: opens LinkedIn Jobs in your Chrome (your own sign-in), goes through every listing — your
  "jobs based on your preferences" or a search you give it — at a human pace, and finds each job's own link (the
  company's posting behind "Apply", or the LinkedIn listing for Easy Apply). It can then match them to your profile
  like `job-search`. It never applies or changes anything on LinkedIn, and stops at any LinkedIn check.
- **`resume-tailor`**: makes a copy of your resume aimed at one job description, so ATS and AI screening see what
  you've really done in the words the job uses. It asks about gaps instead of inventing, checks the result with an
  independent screener and a fabrication audit, and only uses it once you approve. Your original resume is untouched.
- **`job-apply`**: give it one job link or a list. It fills each application in Chrome, asks you in the terminal
  about anything it doesn't know (and remembers the answer), then shows you what it filled and asks before
  submitting. A list is filled in parallel, one tab per job.

No server, database or API key: it runs on the Claude Code login you already have.

## Requirements

- [Claude Code](https://claude.com/claude-code)
- Chrome with the Claude in Chrome extension, signed in. Applications run in your normal
  Chrome, so sites where you're already logged in just work.

## Install

```text
/plugin marketplace add itssumitrai/auto-job-applier
/plugin install auto-job-applier@auto-job-applier
```

From a local clone: `/plugin marketplace add /path/to/auto-job-applier`, then the same install line.

## Use

**Set up once:**

> Set up my job profile. My resume is ~/Documents/Resume.pdf

Claude imports it, shows you what it found, asks a few follow-up questions and saves your profile.

Claude then asks whether it may read `~/job-apply/documents` in every project, which Chrome needs to upload your
resume. If you say yes, it adds that folder to `permissions.additionalDirectories` in `~/.claude/settings.json`
(after a backup). If you'd rather allow it for one session only, type `/add-dir ~/job-apply/documents`.

**Apply:**

> Apply to https://job-boards.greenhouse.io/acme/jobs/123

> Apply to these jobs: <paste several links>

For each job Claude fills the form, asks you about anything new, then shows a summary and asks whether to submit.
With several links, all forms are filled in parallel, questions are asked once for all of them, and you choose which
to submit from one list.

**Do it all for one company:**

> Run a job hunt for ServiceNow

You choose the jobs, answer what's unclear, approve each tailored resume and each submit; Claude does the rest.

**Find the jobs that fit you at a company:**

> Find jobs at ServiceNow that match my profile

> Which of these fit me? https://careers.example.com/jobs/?team=Engineering&region=California

Job boards on Greenhouse, Lever, Ashby, Workday and SmartRecruiters are read through their public listings; other
careers sites are read page by page in your Chrome. You get `~/job-apply/searches/<company>-<date>/results.md` with
the matches (and near-misses, with what's missing), each with its saved job description. Then "apply to the matches".

**Tailor your resume to a job (optional):**

> Tailor my resume for https://jobs.example.com/123

You get a Word file in `~/job-apply/documents/tailored/<company-role>/` with a screening score, the list of changes
and any real gaps. Edit it in Word, Pages or Google Docs, then say "ready": Claude re-checks your edits and makes the
PDF. Once you approve it, `job-apply` attaches it for that job. `job-apply` also offers to tailor first.

**Change things any time:**

> Add Kubernetes to my skills · My notice period is now 4 weeks · Show my saved answers · Import my new resume

## Your data

Everything lives in `~/job-apply/` as Markdown you can read and edit:

| File              | Contents                                                     |
| ----------------- | ------------------------------------------------------------ |
| `profile.md`      | Contact, work authorization, preferences, experience, skills |
| `answers.md`      | Answers you've given to application questions                |
| `documents/`      | The resume that gets uploaded; `tailored/` has per-job copies |
| `searches/`       | Job searches: matching job links and their descriptions      |
| `applications.md` | Every application and its status                             |
| `history/`        | A copy taken before every change                             |

Never stored: SSN or national ID, date of birth, bank or card details. Equal-opportunity (EEO) questions are answered
"decline to self-identify" unless you choose otherwise.

## Limits

- CAPTCHAs, logins and email verification are handed to you; Claude waits while you deal with them.
- Greenhouse, Lever and Ashby forms work best. Workday and other multi-step account-based systems may need you to
  finish parts by hand.

## Previous version

Up to v0.1 this repo was a local server, web app and custom Chrome extension. It was replaced by these two skills
(see [docs/DESIGN.md](docs/DESIGN.md)); the old code is in git history before this change.
