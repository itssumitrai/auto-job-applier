#!/usr/bin/env bash
# Where did the user save their edits? Compares the draft's text with resume.md (timestamps alone give false
# positives: the draft is always written after resume.md), then lists .docx/.pages in ~/Documents, ~/Downloads and
# ~/Desktop saved after the draft (Pages saves a new .pages file; Google Docs downloads a .docx).
# Usage: find-edits.sh <draft.docx> <resume.md>
# Prints "edited-in-place: <draft>" if its text differs, then "candidate: <time> | <file>" lines.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
draft="$1"; md="$2"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
pandoc "$draft" -f docx -t markdown-smart --wrap=none -o "$tmp/raw.md"
python3 "$here/repair-resume-md.py" "$tmp/raw.md" "$tmp/back.md" >/dev/null
cmp -s "$tmp/back.md" "$md" || echo "edited-in-place: $draft"
dirs=(); for d in "$HOME/Documents" "$HOME/Downloads" "$HOME/Desktop"; do [ -d "$d" ] && dirs+=("$d"); done
[ ${#dirs[@]} -gt 0 ] || exit 0
{ find "${dirs[@]}" -maxdepth 3 \( -iname '*.docx' -o -iname '*.pages' \) \
  -newer "$draft" -not -path "$(dirname "$draft")/*" 2>/dev/null || true; } | while read -r f; do
  echo "candidate: $(python3 -c 'import os,sys,time;print(time.strftime("%Y-%m-%d %H:%M",time.localtime(os.path.getmtime(sys.argv[1]))))' "$f") | $f"
done
