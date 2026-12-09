#!/usr/bin/env bash
# Create ~/job-apply (or $JOB_APPLY_DIR) with its folders and .gitignore; move an old ~/.job-apply there first.
# Prints one line per action. Safe to run every time.
set -euo pipefail
dir="${JOB_APPLY_DIR:-$HOME/job-apply}"
old="${JOB_APPLY_OLD_DIR:-$HOME/.job-apply}"
if [ ! -e "$dir" ] && [ -d "$old" ] && [ ! -L "$old" ]; then
  mv "$old" "$dir"
  echo "moved: $old -> $dir (redo upload access: grant-upload-access.py)"
fi
mkdir -p "$dir/documents/tailored" "$dir/documents/base" "$dir/history" "$dir/searches"
ignore="$dir/.gitignore"
[ -f "$ignore" ] || { : > "$ignore"; echo "created: $ignore"; }
for line in 'history/' 'documents/tailored/*/resume.html' 'documents/tailored/*/*.pdf' 'documents/base/resume.html' \
  'searches/*/*.json'; do
  grep -qxF "$line" "$ignore" || { echo "$line" >> "$ignore"; echo "gitignore: added $line"; }
done
echo "ready: $dir"
