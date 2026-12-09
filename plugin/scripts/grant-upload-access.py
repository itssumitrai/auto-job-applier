#!/usr/bin/env python3
"""Allow Claude Code to read the resume folder in every project (needed for Claude in Chrome uploads).

Adds the absolute path of ~/job-apply/documents (or the given dir) to permissions.additionalDirectories in
~/.claude/settings.json, after a backup, keeping every other key; drops the old ~/.job-apply/documents entry.
Run only after the user agreed. Prints "already" or "added: <path> (backup: <file>)".
Usage: grant-upload-access.py [--check] [dir]
"""
import json, os, shutil, sys, time

args = [a for a in sys.argv[1:] if a != "--check"]
check_only = "--check" in sys.argv
target = os.path.realpath(os.path.expanduser(args[0] if args else "~/job-apply/documents"))
old = os.path.realpath(os.path.expanduser("~/.job-apply/documents"))
settings = os.path.expanduser(os.environ.get("CLAUDE_SETTINGS", "~/.claude/settings.json"))

data = {}
if os.path.exists(settings):
    with open(settings) as f:
        text = f.read()
    data = json.loads(text) if text.strip() else {}
dirs = data.get("permissions", {}).get("additionalDirectories", [])
norm = [os.path.realpath(os.path.expanduser(d)) for d in dirs]
if any(target == d or target.startswith(d.rstrip("/") + "/") for d in norm):
    print("already"); sys.exit(0)
if check_only:
    print("missing"); sys.exit(1)

backup = None
if os.path.exists(settings):
    backup = f"{settings}.bak-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(settings, backup)
else:
    os.makedirs(os.path.dirname(settings), exist_ok=True)
perms = data.setdefault("permissions", {})
perms["additionalDirectories"] = [d for d, n in zip(dirs, norm) if n != old] + [target]
tmp = settings + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, indent=2); f.write("\n")
with open(tmp) as f:
    json.load(f)  # validate before replacing
os.replace(tmp, settings)
print(f"added: {target}" + (f" (backup: {backup})" if backup else ""))
