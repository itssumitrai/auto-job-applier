#!/usr/bin/env bash
# Render resume.md to a text-based, single-column PDF: Markdown -> HTML (pandoc) -> PDF (headless Chrome).
# Prints "pdf: <path>" and "pages: <n>". The HTML is temporary.
# Usage: resume-pdf.sh <resume.md> <out.pdf> ["<Full Name>"]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
md="$1"; out="$2"; name="${3:-Resume}"
command -v pandoc >/dev/null || { echo "pandoc not found (macOS: brew install pandoc)" >&2; exit 2; }
chrome="$("$here/find-chrome.sh")" || { echo "Chrome/Chromium not found: export the .docx to PDF from Word/Pages instead" >&2; exit 3; }
mkdir -p "$(dirname "$out")"
out_abs="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
pandoc "$md" -f markdown-smart -t html5 -s -H "$here/../assets/resume-style.html" \
  --metadata pagetitle="$name — Resume" -o "$tmp/resume.html"
"$chrome" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="$out_abs" "file://$tmp/resume.html" >/dev/null 2>&1
[ -s "$out_abs" ] || { echo "PDF was not written" >&2; exit 4; }
echo "pdf: $out_abs"
python3 "$here/pdf-pages.py" "$out_abs"
