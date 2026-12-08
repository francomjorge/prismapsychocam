#!/usr/bin/env bash
set -euo pipefail
npm install --prefix /tmp/prisma-playwright --no-audit --no-fund playwright-core@1.51.1
python3 tests/dreamnet-ui-server.py >/tmp/prisma-ui-http.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
sleep 1
export CHROME_PATH="$(command -v google-chrome || command -v chromium)"
export PLAYWRIGHT_MODULE=/tmp/prisma-playwright/node_modules/playwright-core
node tests/dreamnet-ui-test.cjs
