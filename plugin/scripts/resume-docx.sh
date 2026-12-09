#!/usr/bin/env bash
# Make the editable Word draft from resume.md with the ATS-safe reference styles.
# Usage: resume-docx.sh <resume.md> <out.docx>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
command -v pandoc >/dev/null || { echo "pandoc not found (macOS: brew install pandoc)" >&2; exit 2; }
pandoc "$1" -f markdown-smart -t docx --reference-doc="$here/../assets/resume-reference.docx" -o "$2"
echo "docx: $2"
