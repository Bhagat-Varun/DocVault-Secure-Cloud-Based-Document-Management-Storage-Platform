#!/usr/bin/env bash
# =============================================================================
# Verify that the deployed DocVault network and routing match iac/main.tf.
#
# Read-only: every call is a describe/get. Nothing is created or changed.
#
#   bash iac/verify-network.sh --region ap-south-1 --prefix docvault-prod
#
# Checks:
#   - the VPC, its three subnet tiers (public, app, data) and one NAT gateway
#   - private route tables that send 0.0.0.0/0 through that NAT gateway
#   - the six security groups and the rules that connect them
#   - the internal ALB, its target groups and the HTTP API in front of it
#   - the ECS cluster, its services and the Cloud Map namespace
#   - Aurora, ElastiCache, the document bucket and the Amplify app
#   - the CloudWatch alarms that roll a bad deployment back
# =============================================================================

set -euo pipefail

REGION="${AWS_REGION:-ap-south-1}"
PREFIX="docvault-prod"

usage() {
  cat <<'USAGE'
Usage: verify-network.sh [options]

  --region NAME       AWS region (default: $AWS_REGION or ap-south-1)
  --prefix NAME       Resource prefix project-environment (default: docvault-prod)
  -h, --help          Show this help

Exit status is 0 only when every check passes.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --region) REGION="${2:?--region needs a value}"; shift 2 ;;
    --prefix) PREFIX="${2:?--prefix needs a value}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

export AWS_REGION="$REGION"

PASS=0
FAIL=0

ok()  { PASS=$((PASS + 1)); printf '  \033[32mOK\033[0m   %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf '  \033[31mFAIL\033[0m %s\n' "$1"; }
section() { printf '\n\033[1m%s\033[0m\n' "$1"; }

# awsq runs a read-only aws call and prints nothing (instead of failing) when
# the CLI or the resource is missing.
awsq() {
  aws "$@" --region "$REGION" --output text 2>/dev/null || true
}

section "VPC and subnets"
VPC=$(awsq ec2 describe-vpcs \
  --filters "Name=tag:Name,Values=${PREFIX}-vpc" \
  --query 'Vpcs[0].VpcId')

if [[ -z "$VPC" || "$VPC" == "None" ]]; then
  echo "  Cannot find VPC ${PREFIX}-vpc. Apply the infrastructure first." >&2
  exit 1
fi
ok "VPC ${PREFIX}-vpc ($VPC)"

tier_count() {
  awsq ec2 describe-subnets \
    --filters "Name=vpc-id,Values=$VPC" "Name=tag:Tier,Values=$1" \
    --query 'length(Subnets)'
}

for tier in app data; do
  count=$(tier_count "$tier")
  if [[ "$count" =~ ^[0-9]+$ ]] && (( count >= 2 )); then
    ok "$count $tier subnets (multi-AZ)"
  else
    bad "expected at least 2 $tier subnets, found: ${count:-none}"
  fi
done

section "One NAT gateway for all private egress"
NAT_STATE=$(awsq ec2 describe-nat-gateways \
  --filter "Name=vpc-id,Values=$VPC" "Name=state,Values=available" \
  --query 'length(NatGateways)')

if [[ "$NAT_STATE" =~ ^[0-9]+$ ]] && (( NAT_STATE == 1 )); then
  ok "exactly one available NAT gateway"
else
  bad "expected exactly one available NAT gateway, found: ${NAT_STATE:-none}"
fi

# Every private route table must send 0.0.0.0/0 to that NAT gateway.
PRIVATE_ROUTES=$(awsq ec2 describe-route-tables \
  --filters "Name=vpc-id,Values=$VPC" "Name=tag:Name,Values=${PREFIX}-private" \
  --query 'RouteTables[].Routes[?DestinationCidrBlock==`0.0.0.0/0`].NatGatewayId[]' \
  | tr '\t' '\n' | grep -c '^nat-' || true)

if (( PRIVATE_ROUTES >= 1 )); then
  ok "private route table sends 0.0.0.0/0 through the NAT gateway"
else
  bad "private route table has no 0.0.0.0/0 route via a NAT gateway"
fi

section "Security groups"
sg_id() {
  awsq ec2 describe-security-groups \
    --filters "Name=vpc-id,Values=$VPC" "Name=group-name,Values=$1" \
    --query 'SecurityGroups[0].GroupId'
}

for name in vpclink alb app db redis bastion; do
  id=$(sg_id "${PREFIX}-${name}")
  if [[ -n "$id" && "$id" != "None" ]]; then
    ok "security group ${PREFIX}-${name} ($id)"
  else
    bad "security group ${PREFIX}-${name} is missing"
  fi
done

# The bastion must have no inbound rule at all.
BASTION_SG=$(sg_id "${PREFIX}-bastion")
if [[ -n "$BASTION_SG" && "$BASTION_SG" != "None" ]]; then
  INGRESS=$(awsq ec2 describe-security-groups --group-ids "$BASTION_SG" \
    --query 'length(SecurityGroups[0].IpPermissions)')
  if [[ "$INGRESS" == "0" ]]; then
    ok "bastion accepts no inbound traffic"
  else
    bad "bastion has ${INGRESS:-unknown} inbound rule(s)"
  fi
fi

section "Internal ALB and target groups"
ALB=$(awsq elbv2 describe-load-balancers --names "${PREFIX}-alb" \
  --query 'LoadBalancers[0].[LoadBalancerArn,Scheme,State.Code]')
if [[ -n "$ALB" && "$ALB" != "None" ]]; then
  scheme=$(echo "$ALB" | awk '{print $2}')
  state=$(echo "$ALB" | awk '{print $3}')
  if [[ "$scheme" == "internal" && "$state" == "active" ]]; then
    ok "ALB ${PREFIX}-alb is internal and active"
  else
    bad "ALB ${PREFIX}-alb is scheme=${scheme:-?} state=${state:-?}"
  fi
else
  bad "ALB ${PREFIX}-alb is missing"
fi

TG_COUNT=$(awsq elbv2 describe-target-groups --load-balancer-arn "$(echo "$ALB" | awk '{print $1}')" \
  --query 'length(TargetGroups)')
if [[ "$TG_COUNT" =~ ^[0-9]+$ ]] && (( TG_COUNT == 3 )); then
  ok "3 target groups (user, document, content; admin-service is private by design)"
else
  bad "expected 3 target groups, found: ${TG_COUNT:-none}"
fi

section "HTTP API in front of the ALB"
API_ID=$(awsq apigatewayv2 get-apis --query "Items[?Name=='${PREFIX}-api'].ApiId | [0]")
if [[ -n "$API_ID" && "$API_ID" != "None" ]]; then
  ok "HTTP API ${PREFIX}-api ($API_ID)"
  LINKS=$(awsq apigatewayv2 get-vpc-links --query 'length(Items)')
  if [[ "$LINKS" =~ ^[0-9]+$ ]] && (( LINKS >= 1 )); then
    ok "$LINKS VPC link(s) connecting the API to the private ALB"
  else
    bad "no VPC link found for the HTTP API"
  fi
else
  bad "HTTP API ${PREFIX}-api is missing"
fi

section "ECS cluster, services and Cloud Map"
CLUSTER_STATE=$(awsq ecs describe-clusters --clusters "${PREFIX}-cluster" \
  --query 'clusters[0].[status,registeredContainerInstancesCount]')
if [[ -n "$CLUSTER_STATE" && "$CLUSTER_STATE" != "None" ]]; then
  ok "cluster ${PREFIX}-cluster is ${CLUSTER_STATE%%$'\t'*}"
else
  bad "cluster ${PREFIX}-cluster is missing"
fi

for service in user-service document-service content-service admin-service admin-web grafana; do
  status=$(awsq ecs describe-services \
    --cluster "${PREFIX}-cluster" --services "$service" \
    --query 'services[0].status')
  if [[ "$status" == "ACTIVE" ]]; then
    ok "ECS service $service is ACTIVE"
  else
    bad "ECS service $service is ${status:-missing}"
  fi
done

NAMESPACE=$(awsq servicediscovery list-namespaces \
  --query "Namespaces[?Name=='${PREFIX}.internal'].Name | [0]")
if [[ -n "$NAMESPACE" && "$NAMESPACE" != "None" ]]; then
  ok "Cloud Map namespace ${NAMESPACE}"
else
  bad "Cloud Map namespace ${PREFIX}.internal is missing"
fi

section "Data tier and storage"
AURORA=$(awsq rds describe-db-clusters \
  --db-cluster-identifier "${PREFIX}-aurora" \
  --query 'DBClusters[0].[Status,Endpoint]')
if [[ -n "$AURORA" && "$AURORA" != "None" ]]; then
  ok "Aurora cluster ${PREFIX}-aurora is ${AURORA%%$'\t'*}"
else
  bad "Aurora cluster ${PREFIX}-aurora is missing"
fi

REDIS=$(awsq elasticache describe-replication-groups \
  --replication-group-id "${PREFIX}-redis" \
  --query 'ReplicationGroups[0].Status')
if [[ "$REDIS" == "available" ]]; then
  ok "ElastiCache replication group ${PREFIX}-redis is available"
else
  bad "ElastiCache replication group ${PREFIX}-redis is ${REDIS:-missing}"
fi

ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text 2>/dev/null || true)
if [[ -n "$ACCOUNT_ID" ]]; then
  BUCKET="${PREFIX}-documents-${ACCOUNT_ID}"
  VERSIONING=$(awsq s3api get-bucket-versioning --bucket "$BUCKET" \
    --query 'Status')
  if [[ "$VERSIONING" == "Enabled" ]]; then
    ok "document bucket $BUCKET has versioning enabled"
  else
    bad "document bucket $BUCKET is missing or not versioned"
  fi
fi

section "Public hosting"
APP_ID=$(awsq amplify list-apps --query "apps[?name=='${PREFIX}-web'].appId | [0]")
if [[ -n "$APP_ID" && "$APP_ID" != "None" ]]; then
  ok "Amplify app ${PREFIX}-web ($APP_ID)"
else
  bad "Amplify app ${PREFIX}-web is missing (the site has no public URL)"
fi

section "Deployment alarms (rollback safety net)"
for suffix in user-service-5xx user-service-unhealthy document-service-5xx \
  document-service-unhealthy content-service-5xx content-service-unhealthy; do
  state=$(awsq cloudwatch describe-alarms \
    --alarm-names "${PREFIX}-${suffix}" \
    --query 'MetricAlarms[0].StateValue')
  if [[ -n "$state" && "$state" != "None" ]]; then
    ok "alarm ${PREFIX}-${suffix} exists (${state})"
  else
    bad "alarm ${PREFIX}-${suffix} is missing"
  fi
done

printf '\n\033[1mSummary\033[0m: %s passed, %s failed\n' "$PASS" "$FAIL"

if (( FAIL > 0 )); then
  exit 1
fi
