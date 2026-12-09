#!/usr/bin/env bash
# Render resume.md to a text-based, single-column PDF: Markdown -> HTML (pandoc) -> PDF (headless Chrome).
# Prints "pdf: <path>" and "pages: <n>". The HTML is temporary.
# If the result is longer than MAX_PAGES (default 2), renders again with resume-style-compact.html (smaller type and
# spacing, same words) and prints "fit: compact". Still too long -> exit 5; the words must be cut, by the user.
# Usage: resume-pdf.sh <resume.md> <out.pdf> ["<Full Name>"]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
md="$1"; out="$2"; name="${3:-Resume}"
command -v pandoc >/dev/null || { echo "pandoc not found (macOS: brew install pandoc)" >&2; exit 2; }
chrome="$("$here/find-chrome.sh")" || { echo "Chrome/Chromium not found: export the .docx to PDF from Word/Pages instead" >&2; exit 3; }
mkdir -p "$(dirname "$out")"
out_abs="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
max="${MAX_PAGES:-2}"
render() {  # extra -H files as arguments
  local h=(-H "$here/../assets/resume-style.html") x
  for x in "$@"; do h+=(-H "$x"); done
  pandoc "$md" -f markdown-smart -t html5 -s "${h[@]}" --metadata pagetitle="$name — Resume" -o "$tmp/resume.html"
  rm -f "$out_abs"
  "$chrome" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="$out_abs" "file://$tmp/resume.html" >/dev/null 2>&1
  [ -s "$out_abs" ] || { echo "PDF was not written" >&2; exit 4; }
  python3 "$here/pdf-pages.py" "$out_abs" | sed 's/^pages: //'
}
pages="$(render)"
if [[ "$pages" =~ ^[0-9]+$ ]] && [ "$pages" -gt "$max" ]; then
  pages="$(render "$here/../assets/resume-style-compact.html")"
  echo "fit: compact"
fi
echo "pdf: $out_abs"
echo "pages: $pages"
if [[ "$pages" =~ ^[0-9]+$ ]] && [ "$pages" -gt "$max" ]; then
  echo "still $pages pages (limit $max): shorten the text" >&2; exit 5
fi
