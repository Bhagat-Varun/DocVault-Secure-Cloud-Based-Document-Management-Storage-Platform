#!/usr/bin/env bash
# Re-deploy an earlier build zip of the website from the artifact bucket.
# Usage: scripts/rollback-frontend.sh [version|previous]
source "$(dirname "$0")/_common.sh"
TARGET="${1:-previous}"
BUCKET="${PREFIX}-frontend-artifacts-${ACCOUNT_ID}"
VER="$TARGET"
[ "$TARGET" = "previous" ] && VER=$(ssm_get "/${PROJECT}/${ENVIRONMENT}/frontend/public/previous-good")
[ -n "$VER" ] && [ "$VER" != "None" ] || die "no previous website version recorded; pass a version"
TMP=$(mktemp -d)
aws s3 cp "s3://$BUCKET/frontends/public/$VER.zip" "$TMP/site.zip" --only-show-errors
mkdir -p "$TMP/dist"
if command -v unzip >/dev/null 2>&1; then unzip -q "$TMP/site.zip" -d "$TMP/dist"
else python3 -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "$TMP/site.zip" "$TMP/dist"; fi
"$(dirname "$0")/deploy-frontend.sh" "$TMP/dist" "$VER"
