#!/usr/bin/env python3
"""Repair the Markdown structure of a resume read back from Word/Pages/Google Docs, without changing any words.

Word processors (Pages especially) lose list and heading styles on export, so the read-back text has the name as
body text and bullets as plain paragraphs. This restores the structure the skills rely on:

  # Name                      first line
  (header lines)              kept as they are
  ## Section                  known section names, in the user's own casing
  ### Job title               kept; a bold-only line followed by an "Employer · … · dates" line becomes one
  **Employer** · … · dates    first paragraph under a job title, kept
  - bullet                    every other paragraph in Skills / Experience / Projects / Education / …

Usage: repair-resume-md.py <in.md> <out.md> [<previous.md>]
Prints a summary; with <previous.md>, compares bullet counts per section and warns on differences.
"""
import re
import sys

SECTIONS = {
    "summary", "professional summary", "profile", "about",
    "skills", "technical skills", "core skills",
    "experience", "professional experience", "work experience", "employment",
    "projects", "education", "certifications", "certificates", "languages", "publications", "awards",
}
LIST_SECTIONS = SECTIONS - {"summary", "professional summary", "profile", "about"}
ROLE_SECTIONS = {"experience", "professional experience", "work experience", "employment", "projects"}
BULLET = re.compile(r"^\s*(?:[-*+•▪◦‣]|\d+[.)])\s+")
DATE = re.compile(r"\b((19|20)\d\d|present|current)\b", re.I)


def plain(line):
    return re.sub(r"[*_#\\]", "", line).strip().rstrip(":").strip()


def is_section(line):
    return plain(line).lower() in SECTIONS


def repair(text):
    lines = [l.rstrip() for l in text.replace("\r\n", "\n").split("\n")]
    # paragraphs: pandoc separates them by blank lines
    paras, cur = [], []
    for l in lines:
        if not l.strip() or (BULLET.match(l) and cur):
            if cur:
                paras.append(" ".join(x.strip() for x in cur))
            cur = [l] if l.strip() else []
        else:
            cur.append(l)
    if cur:
        paras.append(" ".join(x.strip() for x in cur))

    out, section, after_role = [], None, False
    for i, p in enumerate(paras):
        nxt = paras[i + 1] if i + 1 < len(paras) else ""
        if i == 0:
            out.append("# " + re.sub(r"^#+\s*", "", p).strip("* ").strip())
            continue
        if p.startswith("#") and not is_section(p) and not p.startswith("###"):
            p = re.sub(r"^#+\s*", "", p)  # stray heading level; handled below
        if is_section(p):
            section = plain(p).lower()
            out.append("## " + plain(p))
            after_role = False
            continue
        if p.startswith("###"):
            out.append("### " + re.sub(r"^#+\s*", "", p))
            after_role = True
            continue
        if section in ROLE_SECTIONS and re.fullmatch(r"\*\*[^*]+\*\*", p) and DATE.search(nxt) and "·" in nxt:
            out.append("### " + p.strip("*"))  # job title that lost its heading style
            after_role = True
            continue
        if section in LIST_SECTIONS:
            if after_role and not BULLET.match(p):
                out.append(p)  # employer · location · dates line
                after_role = False
                continue
            after_role = False
            out.append("- " + BULLET.sub("", p, count=1))
            continue
        out.append(p)

    # blank line between blocks, none between consecutive bullets
    res = []
    for b in out:
        if res and not (b.startswith("- ") and res[-1].startswith("- ")):
            res.append("")
        res.append(b)
    return "\n".join(res) + "\n"


def counts(md):
    c, sec = {}, "(header)"
    for l in md.split("\n"):
        if l.startswith("## "):
            sec = l[3:].strip()
        elif l.startswith("- "):
            c[sec] = c.get(sec, 0) + 1
    return c


def main():
    src, dst = sys.argv[1], sys.argv[2]
    fixed = repair(open(src, encoding="utf-8").read())
    open(dst, "w", encoding="utf-8").write(fixed)
    lines = fixed.split("\n")
    print(f"sections: {sum(l.startswith('## ') for l in lines)}  roles: {sum(l.startswith('### ') for l in lines)}  "
          f"bullets: {sum(l.startswith('- ') for l in lines)}")
    if len(sys.argv) > 3:
        before, after = counts(open(sys.argv[3], encoding="utf-8").read()), counts(fixed)
        for sec in sorted(set(before) | set(after)):
            if before.get(sec, 0) != after.get(sec, 0):
                print(f"check: {sec} had {before.get(sec, 0)} bullets, now {after.get(sec, 0)}")


if __name__ == "__main__":
    main()
