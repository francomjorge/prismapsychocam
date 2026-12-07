#!/usr/bin/env bash
set -euo pipefail
python3 -m http.server 8765 --bind 127.0.0.1 >/tmp/prisma-http.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
sleep 1
chrome=$(command -v google-chrome || command -v chromium)
"$chrome" --headless --no-sandbox --disable-dev-shm-usage --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --dump-dom --virtual-time-budget=10000 http://127.0.0.1:8765/tests/visual-smoke.html >/tmp/prisma-visual.html 2>/tmp/prisma-chrome.log
cat /tmp/prisma-visual.html
grep -q '<body>VISUAL_PASS' /tmp/prisma-visual.html
