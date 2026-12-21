# shellcheck shell=bash
# Shared settings for the ops scripts. Override with environment variables.
set -euo pipefail
# Git Bash / MSYS2 on Windows rewrites arguments that start with "/" (for example the SSM
# parameter name /docvault/prod/...) into C:/ paths and breaks the AWS CLI. Turn that off.
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL='*'
export AWS_REGION="${AWS_REGION:-ap-south-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
PROJECT="${PROJECT:-docvault}"
ENVIRONMENT="${ENVIRONMENT:-prod}"
PREFIX="${PROJECT}-${ENVIRONMENT}"
CLUSTER="${PREFIX}-cluster"
ACCOUNT_ID="${AWS_ACCOUNT_ID:-$(aws sts get-caller-identity --query Account --output text)}"
ECR_REGISTRY="${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"
# API services (behind the load balancer) and the private admin tier, in deploy order.
API_SERVICES=(user-service document-service content-service admin-service)
TOOL_SERVICES=(admin-web grafana)
SERVICES=("${API_SERVICES[@]}" "${TOOL_SERVICES[@]}")
log() { printf '\033[1;34m[%s]\033[0m %s\n' "$(date +%H:%M:%S)" "$*" >&2; }
die() { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "'$1' is not installed (see setup.md step 1)"; }
ssm_get() { aws ssm get-parameter --name "$1" --query Parameter.Value --output text 2>/dev/null || true; }
ssm_put() { aws ssm put-parameter --name "$1" --value "$2" --type String --overwrite >/dev/null; }
