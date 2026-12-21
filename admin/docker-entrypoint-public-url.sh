#!/bin/sh
# Replace the build-time placeholder with the real public site address.
set -eu
URL="${PUBLIC_APP_URL:-http://localhost:8080}"
URL="${URL%/}"
grep -rl "__PUBLIC_APP_URL__" /usr/share/nginx/html 2>/dev/null | while read -r f; do
  sed -i "s|__PUBLIC_APP_URL__|${URL}|g" "$f"
done
exit 0
