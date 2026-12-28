#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/RGB-Fighters}"
WEB_DIR="$(realpath -m "${WEB_DIR:-/var/www/rgbfighters}")"
export FRONTEND_URL="${FRONTEND_URL:-https://rgbfighters.com}"
export USE_SQLITE="${USE_SQLITE:-1}"
export VITE_API_URL="$FRONTEND_URL" VITE_SOCKET_URL="$FRONTEND_URL" VITE_API_BASE="$FRONTEND_URL"
[[ "$WEB_DIR" != / ]] || exit 1
cd "$APP_DIR"
exec 9>.git/deploy.lock
flock -n 9 || { echo "Deployment already running" >&2; exit 1; }
[[ "$(git branch --show-current)" == main ]] || { echo "Expected main" >&2; exit 1; }
git fetch origin main
git merge --ff-only origin/main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || exit 1

# The small production host has limited RAM. Keep builds serial and leave
# installed native modules in place when the dependency manifests match.
export GOMAXPROCS=1
for dir in . server; do
  (
    cd "$dir"
    stamp=node_modules/.rgb-deps
    deps="$(sha256sum package.json package-lock.json)"
    if [[ ! -f "$stamp" || "$(cat "$stamp")" != "$deps" ]]; then
      npm install --no-save --no-audit --no-fund --prefer-offline
      printf '%s\n' "$deps" > "$stamp"
    fi
  )
done
# Give Vite temporary headroom on the 458 MiB VPS. No persistent swap
# or boot configuration changes. Only clean up the file created here.
(
  if (( $(awk '/^MemTotal:|^SwapTotal:/ {sum+=$2} END {print sum}' /proc/meminfo) < 786432 )); then
    swapfile=$(mktemp /var/tmp/rgb-build.XXXXXXXX)
    cleanup() {
      if grep -Fq "$swapfile " /proc/swaps; then
        swapoff "$swapfile" || return 1
      fi
      unlink "$swapfile"
    }
    trap cleanup EXIT
    dd if=/dev/zero of="$swapfile" bs=1M count=384 status=none
    mkswap "$swapfile"
    swapon "$swapfile"
  fi
  npm run build
)
test -s dist/index.html
nginx -t
mkdir -p "$WEB_DIR"
# Keep old hashed assets working for open tabs and publish index.html last.
for file in dist/*; do
  [[ "$file" == dist/index.html ]] || cp -R "$file" "$WEB_DIR/"
done
if pm2 describe rgb-server >/dev/null 2>&1; then
  pm2 restart rgb-server --update-env
else
  pm2 start server/index.js --name rgb-server
fi
curl -fsS --max-time 5 --retry 10 --retry-delay 1 --retry-connrefused \
  "http://127.0.0.1:${PORT:-3001}/api/health"
pm2 save
install -m 644 dist/index.html "$WEB_DIR/.index.new"
mv -f "$WEB_DIR/.index.new" "$WEB_DIR/index.html"
systemctl reload nginx
echo "Deployed $(git rev-parse --short HEAD)"
