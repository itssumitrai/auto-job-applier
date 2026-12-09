#!/usr/bin/env bash
# Print the path of a Chrome/Chromium binary usable for headless PDF printing, or exit 1.
for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
         "/Applications/Chromium.app/Contents/MacOS/Chromium" \
         google-chrome google-chrome-stable chromium chromium-browser; do
  if [ -x "$c" ]; then echo "$c"; exit 0; fi
  if p="$(command -v "$c" 2>/dev/null)"; then echo "$p"; exit 0; fi
done
exit 1
