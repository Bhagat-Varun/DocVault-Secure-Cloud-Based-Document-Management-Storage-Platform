#!/usr/bin/env bash
# Usage: scripts/rollback-service.sh <service|all> [tag|previous]   (default: previous)
source "$(dirname "$0")/_common.sh"
SVC="${1:?service or all}"; TARGET="${2:-previous}"
targets=("$SVC"); [ "$SVC" = "all" ] && targets=("${SERVICES[@]}")
for s in "${targets[@]}"; do
  tag="$TARGET"
  if [ "$TARGET" = "previous" ]; then
    tag=$(ssm_get "/${PROJECT}/${ENVIRONMENT}/previous-good/${s}")
    [ -n "$tag" ] && [ "$tag" != "None" ] || die "no previous-good tag recorded for $s; pass an explicit tag"
  fi
  aws ecr describe-images --repository-name "$PROJECT/$s" --image-ids imageTag="$tag" >/dev/null \
    || die "image $PROJECT/$s:$tag does not exist in ECR"
  "$(dirname "$0")/deploy-service.sh" "$s" "$tag" --rollback
done
