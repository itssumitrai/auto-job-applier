#!/usr/bin/env bash
# Read an edited resume (.docx, or .pages exported via Pages on macOS) back to Markdown with the resume structure
# repaired (name heading, section headings, bullets). Words are never changed. Prints a structure summary.
# Usage: read-edits.sh <edited.docx|edited.pages> <out.md> [<previous resume.md> to compare bullet counts]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
src="$1"; out="$2"; prev="${3:-}"
command -v pandoc >/dev/null || { echo "pandoc not found (macOS: brew install pandoc)" >&2; exit 2; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
case "$src" in
  *.pages)
    src_abs="$(cd "$(dirname "$src")" && pwd)/$(basename "$src")"
    # Opens the document in Pages (or reuses the open window) and exports a copy; never closes or saves it.
    # Pages is sandboxed and can't write to the system temp folder, so export next to the output, then remove it.
    out_dir="$(cd "$(dirname "$out")" && pwd)"; docx="$out_dir/.pages-export-$$.docx"
    trap 'rm -rf "$tmp" "$docx"' EXIT
    osascript -e "with timeout of 90 seconds" \
      -e "tell application \"Pages\" to export (open POSIX file \"$src_abs\") to POSIX file \"$docx\" as Microsoft Word" \
      -e "end timeout" >/dev/null;;
  *) docx="$src";;
esac
pandoc "$docx" -f docx -t markdown-smart --wrap=none -o "$tmp/raw.md"
python3 "$here/repair-resume-md.py" "$tmp/raw.md" "$out" ${prev:+"$prev"}
