#!/usr/bin/env bash
# End-to-end check through Amplify -> API Gateway -> ALB -> ECS.
# Usage: scripts/smoke-test.sh https://main.dxxxx.amplifyapp.com   (or your own domain)
set -euo pipefail
APP="${1:?app url}"; APP="${APP%/}"
check() { # name url expected-status
  local code=000
  for i in 1 2 3 4 5 6; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$2" || echo 000)
    [ "$code" = "$3" ] && { echo "ok   $1 ($code)"; return 0; }
    sleep 10
  done
  echo "FAIL $1: got $code, wanted $3" >&2; return 1
}
check "SPA index"               "$APP/"                         200
check "content-service via API" "$APP/api/content/navigation"   200
check "user-service via API"    "$APP/api/auth/me"              200
# The admin API has no route on the public side: the load balancer answers 403.
check "admin API is NOT public" "$APP/api/admin/auth/me"        403
echo "smoke test passed"
