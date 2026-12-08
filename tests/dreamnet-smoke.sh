#!/usr/bin/env bash
set -euo pipefail
bash tools/prepare_dreamnet.sh
npx --yes --package=esbuild@0.24.2 esbuild tests/dreamnet-smoke.ts --bundle --format=esm --platform=browser --target=es2022 --outfile=tests/dreamnet-smoke.mjs
python3 -m http.server 8766 --bind 127.0.0.1 >/tmp/prisma-dream-http.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
sleep 1
chrome=$(command -v google-chrome || command -v chromium)
timeout 180 "$chrome" --headless --no-sandbox --disable-dev-shm-usage --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --dump-dom --virtual-time-budget=60000 http://127.0.0.1:8766/tests/dreamnet-smoke.html >/tmp/prisma-dream.html 2>/tmp/prisma-dream-chrome.log
cat /tmp/prisma-dream.html
grep -q 'data-result="NEURAL_PASS"' /tmp/prisma-dream.html
