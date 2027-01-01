#!/usr/bin/env python3
"""List a company's open jobs from its public job-board API, keep the ones in the user's area, write descriptions.

Used by the job-search skill. Python standard library only; no login, no API key. The area is never built in: it
comes from --area-def, a search-area file the skill builds from the user's profile (formats.md, "Search area").

  jobs.py fetch <careers-url | ats:board> <out.json> [--company NAME] [--area --area-def FILE]
                [--facet PARAM=ID[,ID]]... [--raw FILE]
      Lists every open job. Supported: Greenhouse, Lever, Ashby, Workday, SmartRecruiters (detected from the URL, or
      given as greenhouse:<board>, lever:<board>, ashby:<board>, smartrecruiters:<company>,
      workday:<host>/<tenant>/<site>). --raw parses saved API responses instead of fetching (tests).
      Workday only: --facet applies the board's own filters (see `facets`; filters on a careers URL are used too);
      --area searches only the board's locations in the area and remote ones. Workday shows at most 2000 jobs per
      search: bigger ones are split per location, and a cut-off listing prints "warning:".
      Exit 4 "unsupported:" = not a known board: collect the jobs in the browser and use `import`.
  jobs.py facets <workday careers-url> [--area-def FILE]
      Prints the board's filters, "parameter<TAB>id<TAB>name<TAB>count" (location ones with their class).
  jobs.py import <out.json> --company NAME --source URL   < TSV lines "title<TAB>location<TAB>url[<TAB>company<TAB>listing url]"
      Jobs collected in the browser, in the same format as `fetch`. From a job site listing many companies (LinkedIn),
      add each job's company and the listing's URL (its id becomes the job id); --company then names the site.
  jobs.py filter <in.json> <out.json> --area-def FILE [--include remote-country,remote,other,unknown]
      Classifies each job's locations (area, remote-country, remote, other, unknown), keeps area plus the included
      classes, prints the counts and one "id<TAB>title<TAB>location<TAB>class[<TAB>company]" line per kept job.
  jobs.py jds <jobs.json> <dir> [id ...]
      Writes <dir>/<slug>.md (formats.md "jd.md") for each job (default all), fetching descriptions the listing
      didn't include. Prints "wrote: <path><TAB><id>" or "missing: <id><TAB><url>" (read that one in the browser).
  jobs.py where "<location>" --area-def FILE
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

def _url_facets(q):
    """Filters set on a Workday careers URL (?locations=..&jobFamilyGroup=..), minus paging/search keys."""
    return {k: v for k, v in q.items() if k not in ("q", "page", "limit", "offset", "source")}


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
            return "workday", {"host": host, "tenant": m.group(1), "site": parts[0], "facets": _url_facets(q)}
    if re.match(r"^wd\d+\.myworkdaysite\.com$", host) and len(parts) >= 3 and parts[0] == "recruiting":
        return "workday", {"host": host, "tenant": parts[1], "site": parts[2], "facets": _url_facets(q)}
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


WD_CAP = 2000  # Workday search results stop here (its "total" too): bigger searches must be split by location


def _wd_facets(facets):
    """Every filter of a Workday board: {parameter: [(id, name, count)]}, nested groups flattened."""
    found = {}

    def walk(fs):
        for f in fs or []:
            p, vals = f.get("facetParameter") or "", f.get("values") or []
            if vals and all("count" in v for v in vals):
                found[p] = [(v["id"], v.get("descriptor") or "", v["count"]) for v in vals]
            walk([v for v in vals if v.get("facetParameter")])

    walk(facets)
    return found


def _wd_sites(found):
    """The board's own location filter: (parameter, [(id, name, count)]). Prefers the "locations" (Sites) facet."""
    locs = {p: v for p, v in found.items() if "location" in p.lower() and "hierarchy" not in p.lower()}
    if "locations" in locs:
        return "locations", locs["locations"]
    return max(locs.items(), key=lambda kv: len(kv[1])) if locs else (None, [])


def workday(b, raw=None, area=False, facets=None):
    """area=True: list only the board's locations in the search area and remote ones (one search each). facets: filters to apply,
    {parameter: [id, ...]} (the board's own, from `facets` or the careers URL's query)."""
    api = f"https://{b['host']}/wday/cxs/{b['tenant']}/{b['site']}"
    base = {k: list(v) for k, v in (facets or b.get("facets") or {}).items()}
    if raw is not None:  # tests: {"pages": {"<sorted applied ids, comma-joined>": page}} or one page
        pages = raw.get("pages") or {"": raw}
        post = lambda body, off: (pages.get(",".join(sorted(sum(body["appliedFacets"].values(), []))), {})
                                  if off == 0 else {"jobPostings": []})
    else:
        post = lambda body, off: http_json(api + "/jobs", dict(body, limit=20, offset=off, searchText=""))
    multi = re.compile(r"^\d+ Locations?$")

    def listing(applied, first=None):
        posts, offset, total = [], 0, None
        while True:
            page = first or post({"appliedFacets": applied}, offset)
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

    def per_site(sites, param, seen):
        """One search per location: each job is listed under every site it's at (its full location list)."""
        for sid, name, _ in sites:
            posts, t = listing(dict(base, **{param: [sid]}))
            if t >= WD_CAP:
                print(f"warning: {name}: Workday lists at most {WD_CAP} jobs per search: jobs past {WD_CAP} there are "
                      f"missing; add filters (`facets`)", file=sys.stderr)
            for j in posts:
                seen.setdefault(j.get("externalPath"), [j, []])[1].append(name)

    page0 = post({"appliedFacets": base}, 0)
    total = page0.get("total") or 0
    param, sites = _wd_sites(_wd_facets(page0.get("facets")))
    if base:
        print(f"filters: {', '.join(f'{k}={len(v)}' for k, v in base.items())} -> {total} jobs", file=sys.stderr)

    if area and sites:  # the board's own location filter does the area: one search for in-area sites, one for remote
        seen, out = {}, []
        groups = {"area": [], "remote": []}
        for sid, name, count in sites:
            c = classify([name])
            if c != "other":
                groups["area" if c == "area" else "remote"].append((sid, name, count))
        for g, gs in groups.items():
            if not gs:
                continue
            posts, t = listing(dict(base, **{param: [x[0] for x in gs]}))
            if t >= WD_CAP:  # still too many: one search per site
                more = {}
                per_site(gs, param, more)
                for k, (j, names) in more.items():
                    if k not in seen:
                        seen[k] = j
                        first = j.get("locationsText", "")
                        out.append(make(j, dedupe(([] if multi.match(first) else [first]) + names)))
                continue
            for j in posts:
                k = j.get("externalPath")
                if k in seen:
                    continue
                seen[k] = j
                first = j.get("locationsText", "")
                locs = [first] if not multi.match(first) else ([first, f"{AREA['name']} (in the board's location filter)"] if g == "area"
                                                                  else [first])
                out.append(make(j, locs))
        print(f"area: {sum(len(g) for g in groups.values())} of {len(sites)} locations searched "
              f"({len(groups['area'])} in {AREA['name']}, {len(groups['remote'])} remote or unclear)", file=sys.stderr)
        return out

    split = sites and (total >= WD_CAP or any(multi.match(j.get("locationsText", ""))
                                              for j in page0.get("jobPostings") or []))
    if not split:
        posts, total = listing(base, page0)
        if total >= WD_CAP:
            print(f"warning: Workday lists at most {WD_CAP} jobs per search and this board has no location filter "
                  f"to split by: jobs past {WD_CAP} are missing; add filters (`facets`)", file=sys.stderr)
        out = [make(j, [j.get("locationsText", "")]) for j in posts]
        if raw is None:  # "3 Locations" says nothing: read those postings for their real locations
            for j in out:
                if multi.match(j["locations"][0] if j["locations"] else ""):
                    fill_detail("workday", j)
        return out
    seen = {}
    per_site(sites, param, seen)
    out = []
    for j, names in seen.values():
        first = j.get("locationsText", "")
        out.append(make(j, dedupe(([] if multi.match(first) else [first]) + names)))
    if len(out) < total < WD_CAP:
        print(f"warning: listed {len(out)} of the {total} the board shows", file=sys.stderr)
    return out


def workday_facets(b, raw=None):
    """Print the board's filters: parameter, id, name, count (location ones with their class)."""
    api = f"https://{b['host']}/wday/cxs/{b['tenant']}/{b['site']}"
    page = raw if raw is not None else http_json(api + "/jobs", {"appliedFacets": {}, "limit": 1, "offset": 0,
                                                                 "searchText": ""})
    if raw is not None and raw.get("pages"):
        page = raw["pages"].get("", {})
    found = _wd_facets(page.get("facets"))
    loc, _ = _wd_sites(found)
    print(f"total: {page.get('total') or 0}" + (" (Workday's cap: the board has more)" if (page.get("total") or 0)
                                                 >= WD_CAP else ""))
    for p, vals in found.items():
        for vid, name, count in sorted(vals, key=lambda v: -v[2]):
            print(f"{p}\t{vid}\t{name}\t{count}" + (f"\t{classify([name])}" if p == loc and AREA else ""))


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

AREA = None  # the user's search area (`--area-def`): built from their profile by the job-search skill
AREA_KEYS = ("name", "names", "region", "names_need_region", "country", "foreign")


def load_area(path):
    """Read a search-area file (formats.md "Search area"); every word list is matched as whole words, any case."""
    global AREA
    try:
        d = json.load(open(path))
    except (OSError, ValueError) as e:
        die(f"area: can't read {path}: {e}")
    missing = [k for k in AREA_KEYS if k not in d]
    if missing:
        die(f"area: {path} lacks {', '.join(missing)} (format: job-profile formats.md, \"Search area\")")
    norm = lambda xs: [w for w in (_norm(x).strip() for x in xs) if w]
    AREA = {k: norm(d[k]) for k in AREA_KEYS if k != "name"}
    AREA["names"] += norm([d["name"]])
    AREA["name"], AREA["region_codes"] = d["name"], bool(d.get("region_codes"))


def need_area():
    if AREA is None:
        die("area: pass --area-def <search-area.json> (the job-search skill builds it from the profile)")
    return AREA


def _norm(s):
    return " " + re.sub(r"[^a-z]+", " ", s.lower()).strip() + " "


def _has(s, words):
    return any(f" {w} " in s for w in words)


def classify_one(seg):
    """area / remote-country (remote in the area's country) / remote / other / unknown."""
    A = need_area()
    s = _norm(seg)
    if not s.strip():
        return "unknown"
    if re.match(r"^\s*\d+ locations?\s*$", seg.strip().lower()):
        return "unknown"
    foreign = _has(s, A["foreign"])
    if not foreign and (_has(s, A["names"]) or (_has(s, A["region"]) and _has(s, A["names_need_region"]))):
        return "area"
    if _has(s, ["remote", "anywhere", "virtual", "work from home", "wfh"]):
        if foreign:
            return "other"
        home = _has(s, A["country"] + A["region"]) or (A["region_codes"] and re.search(r"\b[A-Z]{2}\b", seg))
        return "remote-country" if home else "remote"
    return "other"


CLASSES = ("area", "remote-country", "remote", "other", "unknown")


def classify(locations):
    segs = [p for loc in locations for p in re.split(r"\s*(?:;|\||/|\n| or | & | and )\s*", loc) if p.strip()]
    if not segs:
        return "unknown"
    classes = {classify_one(p) for p in segs}
    for c in CLASSES[:-1]:
        if c in classes:
            return c
    return "unknown"


# ---------- commands ----------

def slug(s, n=60):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-")[:n].strip("-")


def save(path, obj):
    with open(path, "w") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False); f.write("\n")


def _facet_args(a):
    out = {}
    for f in a.facet or []:
        k, _, v = f.partition("=")
        if not k or not v:
            die(f"--facet must be parameter=id[,id...]: {f}")
        out.setdefault(k, []).extend(x for x in v.split(",") if x)
    return out


def cmd_fetch(a):
    src, out = a.pos[0], a.pos[1]
    ats, b = detect(src)
    raw = json.load(open(a.raw)) if a.raw else None
    if a.area:
        need_area()
    if ats == "workday":
        facets = dict(b.get("facets") or {}, **_facet_args(a))
        jobs = workday(b, raw, area=a.area, facets=facets)
        b = dict(b, facets=facets)
    else:
        if a.facet or a.area:
            print("note: --facet/--area apply to Workday boards only; `filter` does the area", file=sys.stderr)
        jobs = {"greenhouse": greenhouse, "lever": lever, "ashby": ashby,
                "smartrecruiters": smartrecruiters}[ats](b, raw)
    company = a.company or (b.get("tenant") or b.get("board")).replace("-", " ").title()
    save(out, {"company": company, "source": src, "ats": ats, "board": b,
               "fetched": datetime.date.today().isoformat(), "jobs": jobs})
    print(f"fetched: {len(jobs)} jobs from {ats} ({company})")
    print(f"wrote: {out}")


def cmd_facets(a):
    ats, b = detect(a.pos[0])
    if ats != "workday":
        die(f"facets: only Workday boards have filters to read ({ats} lists every job in one call)", 4)
    workday_facets(b, json.load(open(a.raw)) if a.raw else None)


def cmd_import(a):
    if not a.company or not a.source:
        die("import needs --company and --source")
    jobs, seen = [], set()
    for line in sys.stdin:
        cols = line.rstrip("\n").split("\t")
        if len(cols) < 3 or not cols[2].startswith("http"):
            continue
        url = cols[2].strip()
        company = cols[3].strip() if len(cols) > 3 else ""
        listing = cols[4].strip() if len(cols) > 4 else ""
        key = listing or url
        if key in seen:
            continue
        seen.add(key)
        jid = re.sub(r"[^\w-]", "", (listing or url).rstrip("/").rsplit("/", 1)[-1])[:40] or str(len(jobs) + 1)
        extra = {k: v for k, v in (("company", company), ("listing_url", listing)) if v}
        jobs.append(job(jid, cols[0], [cols[1]], url, **extra))
    save(a.pos[0], {"company": a.company, "source": a.source, "ats": "browser", "board": {},
                    "fetched": datetime.date.today().isoformat(), "jobs": jobs})
    print(f"imported: {len(jobs)} jobs ({a.company})")
    print(f"wrote: {a.pos[0]}")


def cmd_filter(a):
    data = json.load(open(a.pos[0]))
    need_area()
    keep = {"area"} | set(x for x in (a.include or "").split(",") if x)
    bad = keep - set(CLASSES)
    if bad:
        die(f"filter: --include takes {', '.join(CLASSES[1:])}; not {', '.join(sorted(bad))}")
    counts, kept = {}, []
    for j in data["jobs"]:
        j["where"] = classify(j["locations"])
        counts[j["where"]] = counts.get(j["where"], 0) + 1
        if j["where"] in keep:
            kept.append(j)
    print(f"listed: {len(data['jobs'])}")
    print(f"search area: {AREA['name']}")
    for c in CLASSES:
        print(f"{c}: {counts.get(c, 0)}" + ("" if c in keep else " (not kept)"))
    data["jobs"] = kept
    save(a.pos[1], data)
    print(f"wrote: {a.pos[1]} ({len(kept)} jobs)")
    for j in kept:
        print(f"{j['id']}\t{j['title']}\t{'; '.join(j['locations'])}\t{j['where']}" + (f"\t{j['company']}" if j.get("company") else ""))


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
            f.write(f"# {j['title']} — {j.get('company') or data['company']}\n\n- URL: {j['url']}\n- Location: {'; '.join(j['locations']) or '—'}\n"
                    f"- Read: {today}\n\n{j['description'].strip()}\n")
        j["jd"] = p
        changed = True
        print(f"wrote: {p}\t{j['id']}")
    if changed:
        save(path, data)


def main():
    import argparse
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["fetch", "facets", "import", "filter", "jds", "where"])
    ap.add_argument("pos", nargs="*")
    ap.add_argument("--company"); ap.add_argument("--source"); ap.add_argument("--raw"); ap.add_argument("--include")
    ap.add_argument("--area", action="store_true"); ap.add_argument("--facet", action="append")
    ap.add_argument("--area-def")
    a = ap.parse_args()
    need = {"fetch": 2, "facets": 1, "import": 1, "filter": 2, "jds": 2, "where": 1}[a.cmd]
    if len(a.pos) < need:
        die(f"{a.cmd}: needs {need} argument(s); see --help")
    if a.area_def:
        load_area(a.area_def)
    if a.cmd == "where":
        print(classify([a.pos[0]])); return
    {"fetch": cmd_fetch, "facets": cmd_facets, "import": cmd_import, "filter": cmd_filter, "jds": cmd_jds}[a.cmd](a)


if __name__ == "__main__":
    main()
