#!/usr/bin/env bash
# Copy a data file to ~/job-apply/history/<name>-<YYYYMMDD-HHMMSS>.<ext> before changing it. Prints the backup path.
# Usage: backup.sh <file> [label]   (label replaces <name>, e.g. "apple-resume")
set -euo pipefail
src="$1"; [ -f "$src" ] || { echo "no such file: $src" >&2; exit 1; }
hist="${JOB_APPLY_DIR:-$HOME/job-apply}/history"; mkdir -p "$hist"
base="$(basename "$src")"; name="${2:-${base%.*}}"; ext="${base##*.}"; [ "$ext" = "$base" ] && ext="bak"
dest="$hist/$name-$(date +%Y%m%d-%H%M%S).$ext"
n=1; while [ -e "$dest" ]; do dest="$hist/$name-$(date +%Y%m%d-%H%M%S)-$n.$ext"; n=$((n+1)); done
cp -p "$src" "$dest"; echo "$dest"
