#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Create the IAM roles this stack needs, once, outside Terraform state.
#
# Terraform used to create these roles itself. On an account that already had
# them (or where another stack owns the names) the apply failed with
# EntityAlreadyExists, so the roles are now created here and Terraform only
# looks them up with data sources:
#
#   ${PREFIX}-ecs-execution          ECS task execution role
#   ${PREFIX}-<service>-task         one task role per API service
#   ${PREFIX}-maintenance            SSM maintenance instance role + profile
#
# The script is idempotent: existing roles are kept and their policies are
# updated in place. Run it before the first `terraform apply`, and run it again
# after the apply with --document-bucket so document-api can reach S3 (the
# bucket name is only known after the first apply).
# ---------------------------------------------------------------------------
set -euo pipefail

REGION="${AWS_REGION:-ap-south-1}"
PREFIX="docvault-prod"
SECRET_NAME="docvault-prod/runtime"
DOCUMENT_BUCKET=""

usage() {
  cat <<'USAGE'
Usage: iac/iam/bootstrap.sh [options]

  --region NAME            AWS region (default: ap-south-1 or $AWS_REGION)
  --prefix NAME            Role name prefix (default: docvault-prod)
  --secret-name NAME       Runtime secret name (default: docvault-prod/runtime)
  --document-bucket NAME   S3 bucket for document-api; omit on the first run
  -h, --help               Show this help

Run this before the first terraform apply, then again with
--document-bucket "$(terraform -chdir=iac output -raw document_bucket_name)".
USAGE
}

die() {
  echo "error: $*" >&2
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --region) REGION="$2"; shift 2 ;;
    --prefix) PREFIX="$2"; shift 2 ;;
    --secret-name) SECRET_NAME="$2"; shift 2 ;;
    --document-bucket) DOCUMENT_BUCKET="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1 (use --help)" ;;
  esac
done

command -v aws >/dev/null 2>&1 || die "the AWS CLI is required"

ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text) \
  || die "cannot read the AWS account; check your credentials"
[[ -n "$ACCOUNT_ID" && "$ACCOUNT_ID" != "None" ]] || die "empty AWS account id"

ECS_TRUST='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
EC2_TRUST='{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole"}]}'

role_exists() {
  aws iam get-role --role-name "$1" >/dev/null 2>&1
}

ensure_role() {
  local name="$1" trust="$2"
  if role_exists "$name"; then
    echo "role exists:  $name"
  else
    aws iam create-role --role-name "$name" --assume-role-policy-document "$trust" >/dev/null
    echo "role created: $name"
  fi
}

SECRET_ARN="arn:aws:secretsmanager:${REGION}:${ACCOUNT_ID}:secret:${SECRET_NAME}-*"
SECRET_POLICY=$(cat <<JSON
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["secretsmanager:GetSecretValue"],
      "Resource": ["${SECRET_ARN}"]
    }
  ]
}
JSON
)

# --- ECS task execution role ----------------------------------------------
# Pulls images from ECR and injects the runtime secret into each task.
ensure_role "${PREFIX}-ecs-execution" "$ECS_TRUST"
aws iam attach-role-policy \
  --role-name "${PREFIX}-ecs-execution" \
  --policy-arn "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy" >/dev/null
aws iam put-role-policy \
  --role-name "${PREFIX}-ecs-execution" \
  --policy-name "read-runtime-secrets" \
  --policy-document "$SECRET_POLICY" >/dev/null
echo "execution role policies updated: ECR pull + ${SECRET_NAME}"

# --- Per-service task roles ------------------------------------------------
# Only document-api touches AWS APIs (S3); the rest need no permissions.
for service in content-api admin-api user-api document-api; do
  ensure_role "${PREFIX}-${service}-task" "$ECS_TRUST"
done

if [[ -n "$DOCUMENT_BUCKET" ]]; then
  BUCKET_POLICY=$(cat <<JSON
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:GetObjectVersion",
        "s3:PutObjectTagging"
      ],
      "Resource": ["arn:aws:s3:::${DOCUMENT_BUCKET}/*"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket", "s3:GetBucketVersioning", "s3:PutBucketVersioning"],
      "Resource": ["arn:aws:s3:::${DOCUMENT_BUCKET}"]
    }
  ]
}
JSON
  )
  aws iam put-role-policy \
    --role-name "${PREFIX}-document-api-task" \
    --policy-name "document-bucket-access" \
    --policy-document "$BUCKET_POLICY" >/dev/null
  echo "document-api task role can use s3://${DOCUMENT_BUCKET}"
else
  echo "note: --document-bucket not given; document-api S3 access NOT configured yet."
  echo "      Re-run after the first apply with --document-bucket <bucket>."
fi

# --- Maintenance instance role and profile ---------------------------------
ensure_role "${PREFIX}-maintenance" "$EC2_TRUST"
aws iam attach-role-policy \
  --role-name "${PREFIX}-maintenance" \
  --policy-arn "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" >/dev/null

if aws iam get-instance-profile --instance-profile-name "${PREFIX}-maintenance" >/dev/null 2>&1; then
  echo "instance profile exists: ${PREFIX}-maintenance"
else
  aws iam create-instance-profile --instance-profile-name "${PREFIX}-maintenance" >/dev/null
  echo "instance profile created: ${PREFIX}-maintenance"
fi

if aws iam get-instance-profile --instance-profile-name "${PREFIX}-maintenance" \
  --query 'InstanceProfile.Roles[].RoleName' --output text | tr '\t' '\n' | grep -qx "${PREFIX}-maintenance"; then
  echo "instance profile already carries ${PREFIX}-maintenance"
else
  aws iam add-role-to-instance-profile \
    --instance-profile-name "${PREFIX}-maintenance" \
    --role-name "${PREFIX}-maintenance" >/dev/null
  echo "instance profile linked to ${PREFIX}-maintenance"
fi

echo
echo "IAM ready for Terraform. Next:"
echo "  terraform -chdir=iac plan  # the data sources now resolve"
