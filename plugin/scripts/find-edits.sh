#!/usr/bin/env bash
# List files the user may have saved their edits to, newer than the draft we made: the draft itself if changed,
# plus .docx/.pages in ~/Documents, ~/Downloads and ~/Desktop (Pages saves a new .pages; Google Docs downloads).
# Usage: find-edits.sh <draft.docx> <made-at-file>   (made-at-file: any file written when the draft was made, e.g. resume.md)
set -euo pipefail
draft="$1"; ref="$2"
[ "$draft" -nt "$ref" ] && echo "edited-in-place: $draft"
find "$HOME/Documents" "$HOME/Downloads" "$HOME/Desktop" -maxdepth 3 \( -iname '*.docx' -o -iname '*.pages' \) \
  -newer "$ref" -not -path "$(dirname "$draft")/*" 2>/dev/null | while read -r f; do
  echo "candidate: $(python3 -c 'import os,sys,time;print(time.strftime("%Y-%m-%d %H:%M",time.localtime(os.path.getmtime(sys.argv[1]))))' "$f") | $f"
done
