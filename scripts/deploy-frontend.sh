#!/usr/bin/env bash
# Build output -> artifact bucket -> Amplify manual deployment (the public user website).
# Usage: scripts/deploy-frontend.sh <dist-dir> <version>
source "$(dirname "$0")/_common.sh"
DIST="${1:?dist dir}"; VER="${2:?version}"
BUCKET="${PREFIX}-frontend-artifacts-${ACCOUNT_ID}"
NAME="${PREFIX}-web"
APP_ID=$(aws amplify list-apps --query "apps[?name=='$NAME'].appId|[0]" --output text | tr -d '\r')
[ -n "$APP_ID" ] && [ "$APP_ID" != "None" ] || die "Amplify app $NAME not found (did terraform finish?)"

# zip is missing on Windows Git Bash, so fall back to python or PowerShell.
make_zip() { # <dir> <out.zip>
  if command -v zip >/dev/null 2>&1; then (cd "$1" && zip -qr "$2" .)
  elif command -v python3 >/dev/null 2>&1; then python3 -c "import shutil,sys; shutil.make_archive(sys.argv[2][:-4],'zip',sys.argv[1])" "$1" "$2"
  elif command -v python >/dev/null 2>&1; then python -c "import shutil,sys; shutil.make_archive(sys.argv[2][:-4],'zip',sys.argv[1])" "$1" "$2"
  else die "need 'zip' or python to create the upload package"; fi
}
ZIP="$(mktemp -d)/site.zip"; make_zip "$DIST" "$ZIP"
aws s3 cp "$ZIP" "s3://$BUCKET/frontends/public/$VER.zip" --only-show-errors

# Amplify refuses a new deployment while an earlier job is still unfinished, and a failed
# upload leaves its job PENDING for ever: every later run then dies with "The last
# job(deployment) N was not finished". Cancel leftovers so a retry always works.
for J in $(aws amplify list-jobs --app-id "$APP_ID" --branch-name main --max-results 20 \
             --query "jobSummaries[?status=='PENDING'||status=='RUNNING'].jobId" --output text | tr -d '\r' | tr '\t' '\n'); do
  log "cancelling unfinished Amplify job $J"
  aws amplify stop-job --app-id "$APP_ID" --branch-name main --job-id "$J" >/dev/null 2>&1 || true
done
sleep 3

# The AWS CLI on Git Bash is a native Windows binary and emits CRLF; a trailing \r makes
# the presigned upload URL invalid (curl exits 3, "URL rejected"). Strip it.
OUT=$(aws amplify create-deployment --app-id "$APP_ID" --branch-name main \
        --query '[jobId,zipUploadUrl]' --output text | tr -d '\r')
JOB=$(printf '%s\n' "$OUT" | cut -f1); URL=$(printf '%s\n' "$OUT" | cut -f2)
[ -n "$URL" ] || die "Amplify did not return an upload URL"
# Write the response to a real file: native curl cannot open the MSYS /dev/null device
# (it fails with "curl: (23) client returned ERROR on write").
CODE=$(curl -s -o "$(dirname "$ZIP")/upload.txt" -w '%{http_code}' -X PUT -T "$ZIP" \
         -H 'Content-Type: application/zip' "$URL")
[ "$CODE" = "200" ] || die "zip upload to Amplify failed (HTTP $CODE)"
aws amplify start-deployment --app-id "$APP_ID" --branch-name main --job-id "$JOB" >/dev/null
ST=""
for i in $(seq 1 60); do
  ST=$(aws amplify get-job --app-id "$APP_ID" --branch-name main --job-id "$JOB" --query job.summary.status --output text | tr -d '\r')
  case "$ST" in SUCCEED) break;; FAILED|CANCELLED) die "Amplify deployment $ST";; esac; sleep 5
done
[ "$ST" = "SUCCEED" ] || die "Amplify deployment timed out ($ST)"

LAST="/${PROJECT}/${ENVIRONMENT}/frontend/public/last-good"; PREV="/${PROJECT}/${ENVIRONMENT}/frontend/public/previous-good"
OLD=$(ssm_get "$LAST")
if [ -n "$OLD" ] && [ "$OLD" != "None" ] && [ "$OLD" != "$VER" ]; then ssm_put "$PREV" "$OLD"; fi
ssm_put "$LAST" "$VER"
log "website live: $VER"
