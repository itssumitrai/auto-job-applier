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
mkdir -p "$dir/documents/tailored" "$dir/documents/base" "$dir/history"
if [ ! -f "$dir/.gitignore" ]; then
  printf '%s\n' 'history/' 'documents/tailored/*/resume.html' 'documents/tailored/*/*.pdf' 'documents/base/resume.html' > "$dir/.gitignore"
  echo "created: $dir/.gitignore"
fi
echo "ready: $dir"
