#!/usr/bin/env python3
"""Print "pages: <n>" for a PDF (reads the page-tree /Count; no dependencies)."""
import re, sys
data = open(sys.argv[1], "rb").read()
counts = [int(c) for c in re.findall(rb"/Type\s*/Pages\b[^>]*?/Count\s+(\d+)", data, re.S)] or \
         [int(c) for c in re.findall(rb"/Count\s+(\d+)", data)]
print(f"pages: {max(counts) if counts else 'unknown'}")
