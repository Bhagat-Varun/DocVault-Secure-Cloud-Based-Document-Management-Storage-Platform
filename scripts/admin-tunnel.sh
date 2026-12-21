#!/usr/bin/env bash
# Open the private admin console (and Grafana) on your own computer.
#   Admin console : http://localhost:8443
#   Grafana       : http://localhost:8443/grafana/
# Keep this window open while you work; press Ctrl+C to close the tunnel.
# Needs: AWS CLI + the Session Manager plugin, and the docvault admin-tunnel IAM policy.
# Usage: scripts/admin-tunnel.sh [local-port]      (default 8443; Grafana expects 8443)
source "$(dirname "$0")/_common.sh"
PORT="${1:-8443}"
command -v session-manager-plugin >/dev/null 2>&1 || die "Session Manager plugin is not installed (setup.md, step 1)"
BASTION=$(ssm_get "/${PROJECT}/${ENVIRONMENT}/admin/bastion-instance-id")
HOST=$(ssm_get "/${PROJECT}/${ENVIRONMENT}/admin/remote-host")
[ -n "$BASTION" ] && [ "$BASTION" != "None" ] || die "bastion not found - has terraform finished? (if you set enable_bastion = false there is no tunnel host; set it back to true and apply)"
STATE=$(aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$BASTION" \
  --query 'InstanceInformationList[0].PingStatus' --output text 2>/dev/null || true)
[ "$STATE" = "Online" ] || die "bastion $BASTION is not Online in Session Manager yet (state: ${STATE:-unknown}). Wait 2-3 minutes after terraform apply and retry."
log "tunnel: http://localhost:${PORT}  ->  $HOST:80  (Ctrl+C to stop)"
exec aws ssm start-session --target "$BASTION" \
  --document-name AWS-StartPortForwardingSessionToRemoteHost \
  --parameters "host=${HOST},portNumber=80,localPortNumber=${PORT}"
