#!/usr/bin/env bash
# Build and push EVERY image to ECR from your machine (CI does this afterwards):
#   4 API services, admin-web (admin console), grafana, prometheus sidecar.
# Safe to run again: images whose tag is already in ECR are skipped (tags are immutable).
# Usage: scripts/bootstrap-images.sh [tag]     default tag: short git sha (prints it last)
source "$(dirname "$0")/_common.sh"
cd "$(dirname "$0")/.."
need docker; need git
TAG="${1:-$(git rev-parse --short=12 HEAD)}"
docker info >/dev/null 2>&1 || die "Docker is not running. Start Docker Desktop and try again."
aws ecr get-login-password | docker login --username AWS --password-stdin "$ECR_REGISTRY" >&2

# name | dockerfile | context
IMAGES=(
  "user-service|backend/user-service/Dockerfile|backend"
  "document-service|backend/document-service/Dockerfile|backend"
  "content-service|backend/content-service/Dockerfile|backend"
  "admin-service|backend/admin-service/Dockerfile|backend"
  "admin-web|admin/Dockerfile|admin"
  "grafana|backend/grafana/Dockerfile|backend/grafana"
  "prometheus|backend/prometheus/Dockerfile|backend/prometheus"
)
for entry in "${IMAGES[@]}"; do
  IFS='|' read -r name dockerfile context <<<"$entry"
  if aws ecr describe-images --repository-name "$PROJECT/$name" --image-ids imageTag="$TAG" >/dev/null 2>&1; then
    log "$name:$TAG already in ECR - skipping"; continue
  fi
  log "building $name:$TAG"
  docker build --platform linux/amd64 -f "$dockerfile" -t "$ECR_REGISTRY/$PROJECT/$name:$TAG" "$context" >&2
  docker push "$ECR_REGISTRY/$PROJECT/$name:$TAG" >&2
done
log "all images are in ECR with tag $TAG"
echo "$TAG"
