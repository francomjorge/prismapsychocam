#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
revision=bbc104957c522c4db95a94eb4b1ea86f5fa4d834
upstream=.upstream/waking-dream
mkdir -p .upstream
if [ ! -d "$upstream/.git" ]; then
 git init "$upstream"
 git -C "$upstream" remote add origin https://github.com/joyhughes/waking-dream.git
fi
git -C "$upstream" fetch --depth=1 origin "$revision"
git -C "$upstream" checkout --detach FETCH_HEAD
test "$(git -C "$upstream" rev-parse HEAD)" = "$revision"
npx --yes --package=esbuild@0.24.2 esbuild tools/dreamnet_entry.ts --bundle --format=esm --platform=browser --target=es2020 --outfile=main/web/dreamnet.mjs
cp "$upstream/public/models/four.dnw" main/web/four.dnw
cp "$upstream/public/models/eyeballs.dnw" main/web/eyeballs.dnw
test "$(wc -c < main/web/four.dnw)" = 5198668
test "$(wc -c < main/web/eyeballs.dnw)" = 4840672
sha256sum main/web/dreamnet.mjs main/web/four.dnw main/web/eyeballs.dnw > dreamnet-assets.sha256
