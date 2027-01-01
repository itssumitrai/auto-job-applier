#!/usr/bin/env bash
# Tests for plugin/scripts. Needs python3; the docx/pdf tests also need pandoc and Chrome/Chromium (skipped if absent).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"; s="$root/plugin/scripts"; f="$root/tests/fixtures"
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
pass() { echo "ok - $1"; }

# 1. structure repair restores a Pages-style export without changing words
python3 "$s/repair-resume-md.py" "$f/pages-export.md" "$t/repaired.md" "$f/resume.md" >/dev/null
sed 's/^## EDUCATION$/## Education/' "$t/repaired.md" | diff "$f/resume.md" - && pass "repair restores structure"
words() { tr -c '[:alnum:]%+.' '\n' < "$1" | tr '[:upper:]' '[:lower:]' | grep -v '^$' | sort; }
diff <(words "$f/pages-export.md") <(words "$t/repaired.md") >/dev/null && pass "repair keeps every word"
python3 "$s/repair-resume-md.py" "$f/resume.md" "$t/same.md" >/dev/null && diff "$f/resume.md" "$t/same.md" && pass "repair is a no-op on good input"

# 2. backup + grant-upload-access on a fake home
export JOB_APPLY_DIR="$t/job-apply" JOB_APPLY_OLD_DIR="$t/no-old-dir" CLAUDE_SETTINGS="$t/claude/settings.json"
bash "$s/init-data-dir.sh" >/dev/null && [ -f "$JOB_APPLY_DIR/.gitignore" ] && pass "init-data-dir"
echo hi > "$JOB_APPLY_DIR/profile.md"; b="$(bash "$s/backup.sh" "$JOB_APPLY_DIR/profile.md")"; cmp -s "$b" "$JOB_APPLY_DIR/profile.md" && pass "backup"
mkdir -p "$t/claude"; echo '{"model":"x","permissions":{"allow":["Read"],"additionalDirectories":["~/.job-apply/documents"]}}' > "$CLAUDE_SETTINGS"
mkdir -p "$JOB_APPLY_DIR/documents"
python3 "$s/grant-upload-access.py" "$JOB_APPLY_DIR/documents" | grep -q '^added' && \
python3 -c "import json,sys;d=json.load(open(sys.argv[1]));p=d['permissions'];assert d['model']=='x' and p['allow']==['Read'] and len(p['additionalDirectories'])==1, d" "$CLAUDE_SETTINGS" && \
[ "$(python3 "$s/grant-upload-access.py" "$JOB_APPLY_DIR/documents")" = already ] && pass "grant-upload-access keeps other settings, is idempotent"

# 3. docx round trip and PDF rendering
if command -v pandoc >/dev/null; then
  bash "$s/resume-docx.sh" "$f/resume.md" "$t/r.docx" >/dev/null
  bash "$s/read-edits.sh" "$t/r.docx" "$t/back.md" "$f/resume.md" >/dev/null && diff "$f/resume.md" "$t/back.md" && pass "docx round trip is lossless"
  HOME="$t/home" bash "$s/find-edits.sh" "$t/r.docx" "$f/resume.md" | grep -q edited-in-place && { echo "not ok - find-edits false positive"; exit 1; }
  sed 's/four product teams/five product teams/' "$f/resume.md" > "$t/edited.md"; bash "$s/resume-docx.sh" "$t/edited.md" "$t/r.docx" >/dev/null
  HOME="$t/home" bash "$s/find-edits.sh" "$t/r.docx" "$f/resume.md" | grep -q edited-in-place && pass "find-edits detects real edits only"
  if bash "$s/find-chrome.sh" >/dev/null; then
    out="$(bash "$s/resume-pdf.sh" "$f/resume.md" "$t/r.pdf" "Jane Doe")"; echo "$out" | grep -q '^pages: 1$' && pass "pdf renders (1 page)"
    out="$(MAX_PAGES=0 bash "$s/resume-pdf.sh" "$f/resume.md" "$t/r.pdf" "Jane Doe" 2>&1)" && { echo "not ok - over-limit pdf should fail"; exit 1; }
    echo "$out" | grep -q '^fit: compact$' && echo "$out" | grep -q 'shorten the text' && pass "pdf retries compact, then reports over-limit"
  else echo "skip - no Chrome"; fi
else echo "skip - no pandoc"; fi

# 4. job search: board parsing, location classes, filter, import, jd files, .gitignore upgrade
j="$s/jobs.py"; b="$f/boards"
for src in greenhouse:acme lever:acme ashby:acme smartrecruiters:acme workday:acme.wd1.myworkdayjobs.com/acme/Ext; do
  ats="${src%%:*}"; python3 "$j" fetch "$src" "$t/$ats.json" --company Acme --raw "$b/$ats.json" >/dev/null
done
python3 - "$t" <<'PY' && pass "jobs fetch parses each board"
import json, sys
t = sys.argv[1]; L = lambda a: json.load(open(f"{t}/{a}.json"))["jobs"]
g = L("greenhouse"); assert [x["id"] for x in g] == ["101", "102"], g
assert "- 8+ years of TypeScript" in g[0]["description"] and "web app" in g[0]["description"], g[0]["description"]
l = L("lever"); assert l[0]["locations"] == ["Palo Alto, CA", "Remote - US"] and "- Accessibility" in l[0]["description"], l[0]
a = L("ashby"); assert [x["id"] for x in a] == ["as-1", "as-3"] and a[0]["locations"] == ["Remote", "Oakland"], a
w = L("workday"); assert w[0]["url"] == "https://acme.wd1.myworkdayjobs.com/Ext/job/US-CA-Santa-Clara/Principal-Engineer_JR1", w[0]
assert w[0]["detail_api"].endswith("/wday/cxs/acme/Ext/job/US-CA-Santa-Clara/Principal-Engineer_JR1"), w[0]
sr = L("smartrecruiters"); assert sr[0]["url"] == "https://jobs.smartrecruiters.com/acme/744" and sr[0]["locations"] == ["Sunnyvale, CA, us"], sr
PY
ad="$f/search-area.json"
printf '%s' '{"pages":{"e1,r1":{"total":1,"jobPostings":[{"title":"UI Engineer","externalPath":"/job/X/UI_JR9","locationsText":"US, CA, San Jose","bulletFields":["JR9"]}],"facets":[{"facetParameter":"jobFamilyGroup","values":[{"descriptor":"Engineering","id":"e1","count":1}]}]}}}' > "$t/wdf.raw"
python3 "$j" fetch "https://acme.wd1.myworkdayjobs.com/en-US/Ext?jobFamilyGroup=e1" "$t/wdf.json" --facet workerSubType=r1 --raw "$t/wdf.raw" >/dev/null 2>&1
grep -q '"id": "JR9"' "$t/wdf.json" && grep -q '"workerSubType"' "$t/wdf.json" && pass "jobs fetch applies the board's filters (URL + --facet)"
w="workday:acme.wd1.myworkdayjobs.com/acme/Ext"
python3 "$j" fetch "$w" "$t/wds.json" --raw "$b/workday-split.json" >/dev/null 2>&1
python3 "$j" fetch "$w" "$t/wdn.json" --raw "$b/workday-split.json" --area --area-def "$ad" 2>"$t/wdn.err" >/dev/null
python3 - "$t" <<'PY' && grep -q '^area: 1 of 3 locations searched' "$t/wdn.err" && pass "jobs fetch splits big Workday boards by location"
import json, sys
t = sys.argv[1]; L = lambda a: {x["id"]: x["locations"] for x in json.load(open(f"{t}/{a}.json"))["jobs"]}
assert L("wds") == {"JR1": ["US, CA, Santa Clara"], "JR2": ["US, CA, Santa Clara", "US, WA, Redmond"],
                    "JR3": ["Israel, Yokneam"]}, L("wds")
assert set(L("wdn")) == {"JR1", "JR2"} and "San Francisco Bay Area (in the board's location filter)" in L("wdn")["JR2"], L("wdn")
PY
while IFS='|' read -r loc want; do
  got="$(python3 "$j" where "$loc" --area-def "$ad")"; [ "$got" = "$want" ] || { echo "not ok - where '$loc' = $got, want $want"; exit 1; }
done <<'CASES'
San Francisco, CA|area
US-CA-Sunnyvale|area
US, CA, Santa Clara|area
Hybrid - Bay Area|area
New York, NY; Mountain View, CA|area
Dublin, CA|area
Dublin, Ireland|other
Newark, NJ|other
Richmond, BC, CA|other
San Jose, Costa Rica|other
Remote - US|remote-country
Remote|remote
Remote, UK|other
2 Locations|unknown
CASES
pass "location classes"
cat > "$t/sea.json" <<'JSON'
{"name": "Seattle area", "names": ["seattle", "bellevue", "redmond"], "region": ["wa", "washington"],
 "names_need_region": ["kent"], "country": ["us", "usa", "united states"], "region_codes": true, "foreign": ["canada", "bc"]}
JSON
while IFS='|' read -r loc want; do
  got="$(python3 "$j" where "$loc" --area-def "$t/sea.json")"; [ "$got" = "$want" ] || { echo "not ok - sea '$loc' = $got, want $want"; exit 1; }
done <<'CASES'
US, WA, Redmond|area
Kent, WA|area
Kent, UK|other
San Francisco, CA|other
Remote - US|remote-country
CASES
rc=0; python3 "$j" where "Seattle" >/dev/null 2>&1 || rc=$?
[ "$rc" = 1 ] && pass "the area comes from the area file, none built in"
for ats in greenhouse lever ashby workday smartrecruiters; do python3 "$j" filter "$t/$ats.json" "$t/$ats.area.json" --area-def "$ad" > "$t/$ats.out"; done
grep -q '^area: 1$' "$t/greenhouse.out" && grep -q '^other: 1 (not kept)$' "$t/greenhouse.out" && \
grep -q '^as-1	Product Engineer	Remote; Oakland	area$' "$t/ashby.out" && grep -q '^remote-country: 1 (not kept)$' "$t/lever.out" && \
grep -q '^unknown: 1 (not kept)$' "$t/workday.out" && grep -q '^area: 1$' "$t/smartrecruiters.out" && pass "jobs filter keeps the area"
python3 "$j" filter "$t/lever.json" "$t/lever.all.json" --area-def "$ad" --include remote-country | grep -q 'aaa-2' && pass "jobs filter --include"
python3 "$j" jds "$t/greenhouse.area.json" "$t/jds" > "$t/jds.out"
jd="$(cut -f1 "$t/jds.out" | sed 's/^wrote: //')"
head -1 "$jd" | grep -qx '# Senior Frontend Engineer — Acme' && grep -qx -- '- URL: https://job-boards.greenhouse.io/acme/jobs/101' "$jd" && \
grep -q '^- React$' "$jd" && python3 -c "import json,sys;assert json.load(open(sys.argv[1]))['jobs'][0]['jd']" "$t/greenhouse.area.json" && pass "jobs jds writes jd.md"
printf 'Staff Engineer\tSanta Clara, California\thttps://careers.example.com/jobs/jbr1/staff/\nDup\tx\thttps://careers.example.com/jobs/jbr1/staff/\nNo link\tx\t-\n' | \
  python3 "$j" import "$t/browser.json" --company Example --source https://careers.example.com/jobs/ | grep -q '^imported: 1 jobs' && \
python3 "$j" jds "$t/browser.json" "$t/jds2" | grep -q '^missing: staff	https://careers.example.com/jobs/jbr1/staff/$' && pass "jobs import + missing description"
printf 'Staff Engineer\tSan Mateo, CA (Hybrid)\thttps://careers.example.com/jobs/8356968\tExample Co\thttps://www.linkedin.com/jobs/view/111/\nPrincipal Engineer\tUnited States (Remote)\thttps://www.linkedin.com/jobs/view/222/\tOther Inc\thttps://www.linkedin.com/jobs/view/222/\nDup\tx\thttps://x.example.com/\tX\thttps://www.linkedin.com/jobs/view/111/\n' | \
  python3 "$j" import "$t/li.json" --company LinkedIn --source https://www.linkedin.com/jobs/ | grep -q '^imported: 2 jobs' && \
python3 -c "import json,sys;j=json.load(open(sys.argv[1]))['jobs'];assert [x['id'] for x in j]==['111','222'] and j[0]['company']=='Example Co' and j[0]['url']=='https://careers.example.com/jobs/8356968' and j[0]['listing_url'].endswith('/111/'), j" "$t/li.json" && \
python3 "$j" filter "$t/li.json" "$t/li.area.json" --area-def "$ad" --include remote-country | grep -q '^222	Principal Engineer	United States (Remote)	remote-country	Other Inc$' && pass "jobs import: many companies (LinkedIn)"
rc=0; python3 "$j" fetch https://careers.example.com/jobs/ "$t/x.json" 2>/dev/null || rc=$?; [ "$rc" -eq 4 ] && pass "jobs fetch: unsupported site exits 4"
printf 'history/\n' > "$JOB_APPLY_DIR/.gitignore"; out="$(bash "$s/init-data-dir.sh")"
echo "$out" | grep -q 'added searches/\*/\*.json' && \
[ "$(grep -c . "$JOB_APPLY_DIR/.gitignore")" = 5 ] && [ -d "$JOB_APPLY_DIR/searches" ] && pass "init-data-dir upgrades .gitignore"
# every script with a shebang is executable in git (skills call them directly)
bad="$(cd "$root" && git ls-files -s plugin/scripts | awk '$1 != "100755" {print $4}')"
[ -z "$bad" ] || { echo "not ok - not executable in git: $bad"; exit 1; }; pass "scripts are executable"
