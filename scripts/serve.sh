#!/usr/bin/env bash
# Start the NewsFlip dev server.
#
#   ./scripts/serve.sh
#
# Ctrl-C stops it.
#
# Port 8005 is fixed (registered in SwiftBar): the QR code and phone bookmarks point at it,
# so a "one-off" other port would leave a broken link behind.
#
# -S 0.0.0.0:<port>  Listen on all interfaces so phones on the same Wi-Fi can scan the QR code.
#                    With localhost only, the QR code would open a dead page on every phone.
# -t public          Web root is public/. .env.local, lib/, data/ and cache/ sit outside it;
#                    serving the project root would expose the API keys in .env.local.
# public/router.php  Returns 404 for hidden files (/.something) as a second guard.
# PHP_CLI_SERVER_WORKERS=4
#                    The built-in server is single-threaded. Without workers, one slow AI or
#                    ElevenLabs call (up to 45 s) freezes the page for every visitor.
# max_execution_time=90
#                    Joke generation can retry twice at up to 45 s each; the CLI default is
#                    unlimited, but set it explicitly so a hung call can't hold a worker forever.
set -u
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

port=8005

if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $port is already in use:"
  lsof -nP -iTCP:"$port" -sTCP:LISTEN | tail -n +2
  echo
  echo "If that's NewsFlip, it's already running — open http://localhost:$port"
  echo "If not, free the port:  kill \$(lsof -nP -ti TCP:$port -sTCP:LISTEN)"
  exit 1
fi

command -v php >/dev/null || { echo "php not found in PATH"; exit 1; }
php -m | grep -qx curl || { echo "PHP curl extension missing: AI, news and voice calls would all fail"; exit 1; }

mkdir -p cache

echo "NewsFlip → http://localhost:$port"
for iface in en0 en1 en5 en6; do
  ip=$(ipconfig getifaddr "$iface" 2>/dev/null) || continue
  [ -n "$ip" ] && echo "  phone / LAN ($iface) → http://$ip:$port"
done
echo

export PHP_CLI_SERVER_WORKERS=4
exec php -d max_execution_time=90 -S "0.0.0.0:$port" -t public public/router.php
