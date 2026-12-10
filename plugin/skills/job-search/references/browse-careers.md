# Collect jobs from a company careers site in Chrome

For sites without a supported job-board API (or that refuse scripted requests). Everything runs in the user's own
Chrome through Claude in Chrome, as a normal visit: one tab, the site's own pages and filters. Never send a script
pretending to be a browser from the shell, and never get around a CAPTCHA, login or "access denied": stop and tell
the user.

Load the tools in one `ToolSearch` call:
`select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__find,mcp__claude-in-chrome__get_page_text,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__tabs_close_mcp`.
Call `tabs_context_mcp` once, then work in a tab you create.

## 1. Open the search with filters

Open the careers search page (the user's URL as given, or the company's "Search jobs" page). Use the site's own
filters to narrow the list before collecting: location (the area file's places, or its region / country when that's the
finest option; plus remote when the profile allows it), and team / job type when they clearly match the focus (e.g. Engineering, Professional). Prefer
setting filters through the URL once you've seen the parameters the site uses. Decline optional cookies if a banner
blocks the page.

Read the site's result count ("1 to 20 of 114").

## 2. Collect every page

Find how pages work: `find` "pagination" and read the hrefs of "Next" / page links.

**Page links are URLs** (`?page=2`, `&from=20`, `&offset=`): read every page in place from the tab, so only the
collected rows come back, not the page text. Adapt selectors to the site (check one page first):

```js
const base = new URL(location.href); base.hash = '';
const rows = new Map(); let total = null;
for (let p = 1; p <= 100; p++) {
  const u = new URL(base); if (p > 1) u.searchParams.set('page', p);           // the site's parameter
  const d = new DOMParser().parseFromString(await (await fetch(u)).text(), 'text/html');
  total ??= d.body.innerText.match(/of ([\d,]+)/)?.[1];
  let added = 0;
  for (const a of d.querySelectorAll('a[href*="/jobs/"]')) {                     // the site's job links
    const href = new URL(a.getAttribute('href'), location.origin).href;
    if (rows.has(href)) continue;
    const card = a.closest('li, article, [class*=card], [class*=result]');
    const lines = (card?.innerText || a.textContent).split('\n').map(s => s.trim()).filter(Boolean);
    rows.set(href, [a.textContent.trim() || lines[0], lines.at(-1), href]);     // title, location, url
    added++;
  }
  if (!added) break;
}
window.__jobs = [...rows.values()];
({ total, collected: window.__jobs.length });
```

Then return the rows in chunks small enough not to be truncated (tool results are cut at about 1,000 characters).
Shorten them first: the job id instead of the full URL when `<origin>/jobs/<id>/` opens the same posting (check
one), short codes for repeated cities. About 13 rows per call, all calls in one message:
`window.__jobs.slice(0, 13).map(r => r.join('|')).join('\n')`.

**Cards often show only the first location.** A job found with the site's own location filter set to the area but
whose card shows another city usually has a location in the area too: keep it, record the location as
`<card city> (card); matched site filter <cities>`, and have the matcher confirm it from the posting.

**Pages render only in the browser** (the fetched HTML has no job links, or "Load more" / infinite scroll): use the
page itself: click "Next" / "Load more" (or scroll) and collect the visible rows after each step, until the count
is reached or nothing new appears.

**Check:** collected = the site's count. If not, say how many are missing and why (e.g. the site caps results), and
narrow the filters to collect the rest.

## 3. Save

Pipe the rows (title, location, URL; tab-separated) into
`<scripts>/jobs.py import <folder>/jobs.json --company "<Company>" --source "<search URL>"`. When the location column
is only a city ("Santa Clara"), add the region the filters chose ("Santa Clara, California") so `filter` can place it.

## Reading one job page (matcher)

Descriptions are longer than a `javascript_tool` result can carry (~1,000 characters), so read the text with
`navigate` to the job URL + `get_page_text`. Use the posting's structured data (schema.org `JobPosting`, used by
Google for Jobs) for the facts that a page's text can leave ambiguous: every location, date posted. On the job's
page (or any page of the same site; `fetch` only reaches the same site):

```js
const d = new DOMParser().parseFromString(await (await fetch(URL_OF_JOB)).text(), 'text/html');
const jp = [...d.querySelectorAll('script[type="application/ld+json"]')]
  .flatMap(s => { try { const j = JSON.parse(s.textContent); return j['@graph'] || [j].flat(); } catch { return []; } })
  .find(j => String(j['@type']).includes('JobPosting'));
const text = h => new DOMParser().parseFromString((h || '')
  .replace(/<li[^>]*>/gi, '\n- ').replace(/<(br|\/p|\/li|\/h\d|\/div|\/ul)[^>]*>/gi, '\n'), 'text/html')
  .body.textContent.replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
jp ? { title: jp.title, location: JSON.stringify(jp.jobLocation).slice(0, 600), posted: jp.datePosted,
       words: text(jp.description).split(/\s+/).length } : null;
```

Keep the description, responsibilities and qualifications; drop benefits, EEO and company boilerplate.
