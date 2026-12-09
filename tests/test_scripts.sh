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
