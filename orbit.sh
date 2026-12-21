#!/bin/sh
set -eu
cd "$(dirname "$0")"
url=$(python3 -c 'from pathlib import Path; print(Path("index.html").resolve().as_uri())')
for browser in google-chrome chromium chromium-browser; do
  if command -v "$browser" >/dev/null 2>&1; then
    exec "$browser" --app="$url" --window-size=1440,900
  fi
done
exec xdg-open "$url"
