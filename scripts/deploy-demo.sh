#!/usr/bin/env bash
# Build the key-free demo and upload it, with the portfolio videos, to aobasar.com/projects/NewsFlip/.
# Usage: ./scripts/deploy-demo.sh          (asks nothing; the user approved this target on 2026-12-03)
set -euo pipefail
cd "$(dirname "$0")/.."
URL="https://www.aobasar.com/projects/NewsFlip/"
# Server details stay out of git: DEPLOY_SSH (user@host), DEPLOY_PORT, DEPLOY_DEST come from the environment or .env.local.
env_val() { grep -E "^$1=" .env.local 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'"'" || true; }
REMOTE="${DEPLOY_SSH:-$(env_val DEPLOY_SSH)}"; PORT="${DEPLOY_PORT:-$(env_val DEPLOY_PORT)}"; DEST="${DEPLOY_DEST:-$(env_val DEPLOY_DEST)}"
if [ -z "$REMOTE" ] || [ -z "$PORT" ] || [ -z "$DEST" ]; then
  echo "Set DEPLOY_SSH, DEPLOY_PORT and DEPLOY_DEST in .env.local first." >&2; exit 1
fi
DEMO_PUBLIC_URL="$URL" php scripts/build-demo.php
cp scripts/deploy/demo.htaccess dist/demo/.htaccess
mkdir -p dist/demo/video
cp dist/video/newsflip-16x9.mp4 dist/video/newsflip-1x1-linkedin.mp4 dist/demo/video/ 2>/dev/null || true
[ -f dist/video/newsflip-poster.jpg ] && cp dist/video/newsflip-poster.jpg dist/demo/video/
rsync -az --delete -e "ssh -p $PORT" dist/demo/ "$REMOTE:$DEST/"
echo "Uploaded: $URL"
