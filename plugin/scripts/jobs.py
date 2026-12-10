#!/usr/bin/env python3
"""List a company's open jobs from its public job-board API, keep the ones in an area, write their descriptions.

Used by the job-search skill. Python standard library only; no login, no API key.

  jobs.py fetch <careers-url | ats:board> <out.json> [--company NAME] [--skip-other] [--raw FILE]
      Lists every open job. Supported: Greenhouse, Lever, Ashby, Workday, SmartRecruiters (detected from the URL, or
      given as greenhouse:<board>, lever:<board>, ashby:<board>, smartrecruiters:<company>,
      workday:<host>/<tenant>/<site>). --raw parses one saved API response instead of fetching (tests).
      Workday shows at most 2000 jobs per search: bigger boards (and ones with "N Locations" postings) are listed
      per location of the board's own filter. --skip-other leaves out the locations clearly outside the Bay Area
      (Workday only; remote and unclear ones are still listed).
      Exit 4 "unsupported:" = not a known board: collect the jobs in the browser and use `import`.
  jobs.py import <out.json> --company NAME --source URL   < TSV lines "title<TAB>location<TAB>url"
      Jobs collected in the browser, in the same format as `fetch`.
  jobs.py filter <in.json> <out.json> [--include remote-us,remote,unknown]
      Classifies each job's locations (bay-area, remote-us, remote, other, unknown), keeps bay-area plus the
      included classes, prints the counts and one "id<TAB>title<TAB>location" line per kept job.
  jobs.py jds <jobs.json> <dir> [id ...]
      Writes <dir>/<slug>.md (formats.md "jd.md") for each job (default all), fetching descriptions the listing
      didn't include. Prints "wrote: <path><TAB><id>" or "missing: <id><TAB><url>" (read that one in the browser).
  jobs.py where "<location>"
      Prints the class of one location string.
"""
import datetime, html, html.parser, json, re, sys, time, urllib.error, urllib.parse, urllib.request

UA = "auto-job-applier job-search (+https://github.com/itssumitrai/auto-job-applier)"


def die(msg, code=1):
    print(msg, file=sys.stderr)
    sys.exit(code)


class FetchError(Exception):
    pass


def http_json(url, body=None, soft=False):
    """GET (or POST body) JSON. Retries 429/5xx with backoff. soft=True raises FetchError instead of exiting."""
    data = json.dumps(body).encode() if body is not None else None
    headers = {"User-Agent": UA, "Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    err = ""
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers), timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            err = f"http {e.code}: {url}"
            if e.code not in (429, 500, 502, 503, 504):
                break
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            err = f"network error: {url}: {e}"
        if attempt < 3:
            time.sleep(5 * 2 ** attempt)
    if soft:
        raise FetchError(err)
    die(err, 3)


# ---------- HTML -> text ----------

class _Text(html.parser.HTMLParser):
    BLOCK = {"p", "div", "br", "section", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "table"}

    def __init__(self):
        super().__init__(); self.out = []

    def handle_starttag(self, tag, attrs):
        if tag == "li":
            self.out.append("\n- ")
        elif tag in self.BLOCK:
            self.out.append("\n\n" if tag != "br" else "\n")
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.out.append("### ")

    def handle_endtag(self, tag):
        if tag in self.BLOCK or tag == "li":
            self.out.append("\n")

    def handle_data(self, d):
        self.out.append(re.sub(r"\s+", " ", d))


def text_of(s):
    if not s:
        return ""
    if "<" not in s and "&lt;" in s:
        s = html.unescape(s)  # Greenhouse sends escaped HTML
    if "<" not in s:
        return s.strip()
    p = _Text(); p.feed(s); p.close()
    lines = [ln.strip() for ln in "".join(p.out).splitlines()]
    t = "\n".join(lines)
    t = re.sub(r"\n- \n", "\n", t)
    return re.sub(r"\n{3,}", "\n\n", t).strip()


# ---------- source detection ----------

def detect(src):
    m = re.match(r"^(greenhouse|lever|ashby|smartrecruiters|workday):(.+)$", src)
    if m:
        ats, board = m.groups()
        if ats == "workday":
            parts = board.strip("/").split("/")
            if len(parts) != 3:
                die("workday source must be workday:<host>/<tenant>/<site>")
            return ats, {"host": parts[0], "tenant": parts[1], "site": parts[2]}
        return ats, {"board": board.strip("/")}
    u = urllib.parse.urlparse(src if "://" in src else "https://" + src)
    host, parts = u.netloc.lower(), [p for p in u.path.split("/") if p]
    q = urllib.parse.parse_qs(u.query)
    if host.endswith("greenhouse.io"):
        if "for" in q:
            return "greenhouse", {"board": q["for"][0]}
        if host.startswith("boards-api") and len(parts) >= 3:
            return "greenhouse", {"board": parts[2]}
        if parts and parts[0] != "embed":
            return "greenhouse", {"board": parts[0]}
    if host in ("jobs.lever.co", "jobs.eu.lever.co") and parts:
        return "lever", {"board": parts[0]}
    if host == "jobs.ashbyhq.com" and parts:
        return "ashby", {"board": parts[0]}
    if host in ("jobs.smartrecruiters.com", "careers.smartrecruiters.com") and parts:
        return "smartrecruiters", {"board": parts[0]}
    m = re.match(r"^([\w-]+)\.wd\d+\.myworkdayjobs\.com$", host)
    if m:
        parts = [p for p in parts if not re.match(r"^[a-z]{2}-[A-Z]{2}$", p)]
        if parts:
            return "workday", {"host": host, "tenant": m.group(1), "site": parts[0]}
    if re.match(r"^wd\d+\.myworkdaysite\.com$", host) and len(parts) >= 3 and parts[0] == "recruiting":
        return "workday", {"host": host, "tenant": parts[1], "site": parts[2]}
    die(f"unsupported: {src} (not a Greenhouse/Lever/Ashby/Workday/SmartRecruiters board; "
        "find the board link on the page, or collect the jobs in the browser and use `import`)", 4)


# ---------- per-ATS listing ----------

def job(id, title, locations, url, apply_url=None, department="", description=None, remote=None, **extra):
    d = {"id": str(id), "title": (title or "").strip(), "locations": [l.strip() for l in locations if l and l.strip()],
         "url": url, "apply_url": apply_url or url, "department": department or "",
         "description": description, "remote": remote}
    d.update(extra)
    return d


def greenhouse(b, raw=None):
    data = raw or http_json(f"https://boards-api.greenhouse.io/v1/boards/{b['board']}/jobs?content=true")
    out = []
    for j in data.get("jobs", []):
        locs = [(j.get("location") or {}).get("name", "")]
        locs += [o.get("location") or o.get("name", "") for o in j.get("offices") or []]
        out.append(job(j["id"], j.get("title"), dedupe(locs), j.get("absolute_url"),
                       department=", ".join(d.get("name", "") for d in j.get("departments") or []),
                       description=text_of(j.get("content"))))
    return out


def lever(b, raw=None):
    data = raw if raw is not None else http_json(f"https://api.lever.co/v0/postings/{b['board']}?mode=json")
    out = []
    for j in data:
        c = j.get("categories") or {}
        locs = dedupe([c.get("location", "")] + list(c.get("allLocations") or []))
        parts = [j.get("descriptionPlain") or text_of(j.get("description"))]
        for l in j.get("lists") or []:
            parts.append("### " + (l.get("text") or "").strip() + "\n\n" + text_of("<ul>" + (l.get("content") or "") + "</ul>"))
        parts.append(j.get("additionalPlain") or text_of(j.get("additional")))
        out.append(job(j["id"], j.get("text"), locs, j.get("hostedUrl"), j.get("applyUrl"),
                       department=c.get("team", ""), description="\n\n".join(p.strip() for p in parts if p and p.strip()),
                       remote=(j.get("workplaceType") == "remote") or None))
    return out


def ashby(b, raw=None):
    data = raw or http_json(f"https://api.ashbyhq.com/posting-api/job-board/{b['board']}")
    out = []
    for j in data.get("jobs", []):
        if j.get("isListed") is False:
            continue
        locs = [j.get("location", "")] + [s.get("location", "") for s in j.get("secondaryLocations") or []]
        pa = ((j.get("address") or {}).get("postalAddress") or {})
        if pa.get("addressLocality"):
            locs.append(", ".join(x for x in (pa.get("addressLocality"), pa.get("addressRegion"), pa.get("addressCountry")) if x))
        out.append(job(j["id"], j.get("title"), dedupe(locs), j.get("jobUrl"), j.get("applyUrl"),
                       department=j.get("department") or j.get("team") or "",
                       description=j.get("descriptionPlain") or text_of(j.get("descriptionHtml")),
                       remote=j.get("isRemote")))
    return out


WD_CAP = 2000  # Workday search results stop here (its "total" too): bigger boards must be split by location


def _wd_sites(facets):
    """The board's own location filter: (parameter, [(id, name, count)]). Prefers the "locations" (Sites) facet."""
    found = {}

    def walk(fs):
        for f in fs or []:
            p, vals = f.get("facetParameter") or "", f.get("values") or []
            if vals and all("count" in v for v in vals) and "location" in p.lower() and "hierarchy" not in p.lower():
                found[p] = [(v["id"], v.get("descriptor") or "", v["count"]) for v in vals]
            walk([v for v in vals if v.get("facetParameter")])

    walk(facets)
    if "locations" in found:
        return "locations", found["locations"]
    return max(found.items(), key=lambda kv: len(kv[1])) if found else (None, [])


def workday(b, raw=None, skip_other=False):
    api = f"https://{b['host']}/wday/cxs/{b['tenant']}/{b['site']}"
    if raw is not None:  # tests: {"pages": {"": first page, "<site id>": that site's page}} or one page
        pages = raw.get("pages") or {"": raw}
        post = lambda body, off: (pages.get(next(iter(sum(body["appliedFacets"].values(), [])), ""), {})
                                  if off == 0 else {"jobPostings": []})
    else:
        post = lambda body, off: http_json(api + "/jobs", dict(body, limit=20, offset=off, searchText=""))
    multi = re.compile(r"^\d+ Locations?$")

    def listing(facets, first=None):
        posts, offset, total = [], 0, None
        while True:
            page = first or post({"appliedFacets": facets}, offset)
            first = None
            if total is None or page.get("total"):
                total = page.get("total") or 0
            got = page.get("jobPostings") or []
            posts += got
            offset += len(got)
            if not got or offset >= total or offset >= WD_CAP:
                return posts, total
            if raw is None:
                time.sleep(0.2)

    def make(j, locs):
        path = j.get("externalPath", "")
        jid = (j.get("bulletFields") or [path.rsplit("_", 1)[-1]])[0]
        return job(jid, j.get("title"), locs, f"https://{b['host']}/{b['site']}{path}", detail_api=api + path)

    page0 = post({"appliedFacets": {}}, 0)
    total = page0.get("total") or 0
    param, sites = _wd_sites(page0.get("facets"))
    split = sites and (total >= WD_CAP or skip_other or any(multi.match(j.get("locationsText", ""))
                                                            for j in page0.get("jobPostings") or []))
    if not split:
        posts, total = listing({}, page0)
        if total >= WD_CAP:
            print(f"warning: Workday lists at most {WD_CAP} jobs per search and this board has no location filter "
                  f"to split by: jobs past {WD_CAP} are missing", file=sys.stderr)
        out = [make(j, [j.get("locationsText", "")]) for j in posts]
        if raw is None:  # "3 Locations" says nothing: read those postings for their real locations
            for j in out:
                if multi.match(j["locations"][0] if j["locations"] else ""):
                    fill_detail("workday", j)
        return out
    # Split by the board's location filter: each job is listed under every site it's at, which also gives the full
    # location list of "N Locations" postings without reading each one.
    seen, skipped = {}, [0, 0]
    for sid, name, count in sites:
        if skip_other and classify([name]) == "other":
            skipped[0] += 1; skipped[1] += count
            continue
        posts, t = listing({param: [sid]})
        if t >= WD_CAP:
            print(f"warning: {name}: Workday lists at most {WD_CAP} jobs per search: jobs past {WD_CAP} there are "
                  f"missing", file=sys.stderr)
        for j in posts:
            rec = seen.setdefault(j.get("externalPath"), [j, []])
            rec[1].append(name)
    out = []
    for j, names in seen.values():
        first = j.get("locationsText", "")
        out.append(make(j, dedupe(([] if multi.match(first) else [first]) + names)))
    if skipped[0]:
        print(f"skipped: {skipped[0]} location(s) outside the area ({skipped[1]} listings)", file=sys.stderr)
    elif len(out) < total < WD_CAP:
        print(f"warning: listed {len(out)} of the {total} the board shows", file=sys.stderr)
    return out


def smartrecruiters(b, raw=None):
    api = f"https://api.smartrecruiters.com/v1/companies/{b['board']}/postings"
    pages, offset, total = [], 0, None
    if raw is not None:
        pages = [raw]
    else:
        while total is None or offset < total:
            page = http_json(f"{api}?limit=100&offset={offset}")
            total = page.get("totalFound") or 0
            pages.append(page)
            if not page.get("content"):
                break
            offset += len(page["content"])
    out = []
    for page in pages:
        for j in page.get("content") or []:
            l = j.get("location") or {}
            loc = l.get("fullLocation") or ", ".join(x for x in (l.get("city"), l.get("region"), l.get("country")) if x)
            out.append(job(j["id"], j.get("name"), [loc], f"https://jobs.smartrecruiters.com/{b['board']}/{j['id']}",
                           department=(j.get("department") or {}).get("label", ""), remote=l.get("remote"),
                           detail_api=f"{api}/{j['id']}"))
    return out


def fill_detail(ats, j):
    """Fetch the posting itself for its description (and Workday's full location list)."""
    if not j.get("detail_api"):
        return False
    time.sleep(0.5)  # boards rate-limit bursts of posting reads
    try:
        d = http_json(j["detail_api"], soft=True)
    except FetchError as e:
        print(f"warning: {e}", file=sys.stderr)
        return False
    if ats == "workday":
        info = d.get("jobPostingInfo") or {}
        j["locations"] = dedupe([info.get("location", "")] + list(info.get("additionalLocations") or []))
        j["description"] = text_of(info.get("jobDescription"))
        if info.get("externalUrl"):
            j["url"] = j["apply_url"] = info["externalUrl"]
    elif ats == "smartrecruiters":
        secs = ((d.get("jobAd") or {}).get("sections") or {})
        parts = []
        for k in ("jobDescription", "qualifications", "additionalInformation"):
            s = secs.get(k) or {}
            if s.get("text"):
                parts.append("### " + (s.get("title") or k) + "\n\n" + text_of(s["text"]))
        j["description"] = "\n\n".join(parts)
        j["apply_url"] = d.get("applyUrl") or j["apply_url"]
    return bool(j.get("description"))


def dedupe(xs):
    seen, out = set(), []
    for x in xs:
        k = (x or "").strip().lower()
        if k and k not in seen:
            seen.add(k); out.append(x.strip())
    return out


# ---------- location classes ----------

GENERIC = ["bay area", "silicon valley", "sf bay", "san francisco bay", "sfba", "sf"]
# Safe without a state: no well-known place of the same name outside the Bay Area.
CITIES = """san francisco|south san francisco|oakland|berkeley|emeryville|san jose|sunnyvale|mountain view|palo alto|
east palo alto|menlo park|redwood city|redwood shores|san mateo|foster city|burlingame|san bruno|millbrae|daly city|
pacifica|half moon bay|cupertino|santa clara|milpitas|los gatos|los altos|los altos hills|morgan hill|gilroy|
pleasanton|livermore|san ramon|walnut creek|pleasant hill|danville|orinda|moraga|el cerrito|san leandro|castro valley|
union city|san pablo|pittsburg|vallejo|benicia|napa|petaluma|santa rosa|novato|san rafael|mill valley|sausalito|
vacaville|sonoma|atherton|portola valley""".replace("\n", "").split("|")
# Need "CA"/"California" next to them (Dublin, Ireland; Newark, NJ; Richmond, VA; ...).
CA_ONLY = """fremont|newark|hayward|alameda|dublin|richmond|concord|campbell|saratoga|san carlos|belmont|brisbane|
albany|lafayette|martinez|antioch|brentwood|fairfield|hercules|larkspur|woodside|hillsborough|san anselmo|
corte madera|tiburon|pinole|suisun city""".replace("\n", "").split("|")
FOREIGN = """costa rica|mexico|philippines|ireland|united kingdom|uk|england|canada|australia|india|spain|chile|
colombia|argentina|brazil|peru|cuba|germany|france|netherlands|israel|japan|singapore|china|poland|portugal|
remote emea|emea|apac|latam|british columbia|bc|ontario|quebec|alberta""".replace("\n", "").split("|")
US = ["us", "usa", "u s", "u s a", "united states", "united states of america", "north america", "americas", "nationwide",
      "california", "ca", "anywhere in the us"]


def _norm(s):
    return " " + re.sub(r"[^a-z]+", " ", s.lower()).strip() + " "


def _has(s, words):
    return any(f" {w} " in s for w in words)


def classify_one(seg):
    s = _norm(seg)
    if not s.strip():
        return "unknown"
    if re.match(r"^\s*\d+ locations?\s*$", seg.strip().lower()):
        return "unknown"
    foreign = _has(s, FOREIGN)
    has_ca = _has(s, ["ca", "california"])
    if not foreign and (_has(s, GENERIC) or _has(s, CITIES) or (has_ca and _has(s, CA_ONLY))):
        return "bay-area"
    if _has(s, ["remote", "anywhere", "virtual", "work from home", "wfh"]):
        if foreign:
            return "other"
        return "remote-us" if _has(s, US) or re.search(r"\b[A-Z]{2}\b", seg) else "remote"
    return "other"


def classify(locations):
    segs = [p for loc in locations for p in re.split(r"\s*(?:;|\||/|\n| or | & | and )\s*", loc) if p.strip()]
    if not segs:
        return "unknown"
    classes = {classify_one(p) for p in segs}
    for c in ("bay-area", "remote-us", "remote", "other"):
        if c in classes:
            return c
    return "unknown"


# ---------- commands ----------

def slug(s, n=60):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-")[:n].strip("-")


def save(path, obj):
    with open(path, "w") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False); f.write("\n")


def cmd_fetch(a):
    src, out = a.pos[0], a.pos[1]
    ats, b = detect(src)
    raw = json.load(open(a.raw)) if a.raw else None
    fn = {"greenhouse": greenhouse, "lever": lever, "ashby": ashby, "workday": workday,
          "smartrecruiters": smartrecruiters}[ats]
    jobs = fn(b, raw, skip_other=True) if ats == "workday" and a.skip_other else fn(b, raw)
    company = a.company or (b.get("tenant") or b.get("board")).replace("-", " ").title()
    save(out, {"company": company, "source": src, "ats": ats, "board": b,
               "fetched": datetime.date.today().isoformat(), "jobs": jobs})
    print(f"fetched: {len(jobs)} jobs from {ats} ({company})")
    print(f"wrote: {out}")


def cmd_import(a):
    if not a.company or not a.source:
        die("import needs --company and --source")
    jobs, seen = [], set()
    for line in sys.stdin:
        cols = line.rstrip("\n").split("\t")
        if len(cols) < 3 or not cols[2].startswith("http"):
            continue
        url = cols[2].strip()
        if url in seen:
            continue
        seen.add(url)
        jid = re.sub(r"[^\w-]", "", url.rstrip("/").rsplit("/", 1)[-1])[:40] or str(len(jobs) + 1)
        jobs.append(job(jid, cols[0], [cols[1]], url))
    save(a.pos[0], {"company": a.company, "source": a.source, "ats": "browser", "board": {},
                    "fetched": datetime.date.today().isoformat(), "jobs": jobs})
    print(f"imported: {len(jobs)} jobs ({a.company})")
    print(f"wrote: {a.pos[0]}")


def cmd_filter(a):
    data = json.load(open(a.pos[0]))
    keep = {"bay-area"} | set(x for x in (a.include or "").split(",") if x)
    counts, kept = {}, []
    for j in data["jobs"]:
        j["where"] = classify(j["locations"])
        counts[j["where"]] = counts.get(j["where"], 0) + 1
        if j["where"] in keep:
            kept.append(j)
    print(f"listed: {len(data['jobs'])}")
    for c in ("bay-area", "remote-us", "remote", "other", "unknown"):
        print(f"{c}: {counts.get(c, 0)}" + ("" if c in keep else " (not kept)"))
    data["jobs"] = kept
    save(a.pos[1], data)
    print(f"wrote: {a.pos[1]} ({len(kept)} jobs)")
    for j in kept:
        print(f"{j['id']}\t{j['title']}\t{'; '.join(j['locations'])}\t{j['where']}")


def cmd_jds(a):
    import os
    path, d, ids = a.pos[0], a.pos[1], set(a.pos[2:])
    data = json.load(open(path))
    os.makedirs(d, exist_ok=True)
    today, changed = datetime.date.today().isoformat(), False
    for j in data["jobs"]:
        if ids and j["id"] not in ids:
            continue
        if not j.get("description") and j.get("detail_api"):
            fill_detail(data["ats"], j); changed = True
        if not j.get("description"):
            print(f"missing: {j['id']}\t{j['url']}"); continue
        p = os.path.join(d, f"{slug(j['title'])}-{slug(j['id'], 12)}.md")
        with open(p, "w") as f:
            f.write(f"# {j['title']} — {data['company']}\n\n- URL: {j['url']}\n- Location: {'; '.join(j['locations']) or '—'}\n"
                    f"- Read: {today}\n\n{j['description'].strip()}\n")
        j["jd"] = p
        changed = True
        print(f"wrote: {p}\t{j['id']}")
    if changed:
        save(path, data)


def main():
    import argparse
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["fetch", "import", "filter", "jds", "where"])
    ap.add_argument("pos", nargs="*")
    ap.add_argument("--company"); ap.add_argument("--source"); ap.add_argument("--raw"); ap.add_argument("--include")
    ap.add_argument("--skip-other", action="store_true")
    a = ap.parse_args()
    need = {"fetch": 2, "import": 1, "filter": 2, "jds": 2, "where": 1}[a.cmd]
    if len(a.pos) < need:
        die(f"{a.cmd}: needs {need} argument(s); see --help")
    if a.cmd == "where":
        print(classify([a.pos[0]])); return
    {"fetch": cmd_fetch, "import": cmd_import, "filter": cmd_filter, "jds": cmd_jds}[a.cmd](a)


if __name__ == "__main__":
    main()
