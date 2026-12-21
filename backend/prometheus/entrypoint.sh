#!/bin/sh
# Prometheus has no env expansion in its config, so render the template first.
set -eu
: "${AMP_REMOTE_WRITE_URL:?}" "${AWS_REGION:?}" "${SERVICE_NAME:?}" "${ENVIRONMENT:=production}"
sed -e "s|__AMP_REMOTE_WRITE_URL__|${AMP_REMOTE_WRITE_URL}|" \
    -e "s|__AWS_REGION__|${AWS_REGION}|" \
    -e "s|__SERVICE_NAME__|${SERVICE_NAME}|" \
    -e "s|__ENVIRONMENT__|${ENVIRONMENT}|" \
    /etc/prometheus/prometheus.yml.tpl > /tmp/prometheus.yml
exec /bin/prometheus --agent --config.file=/tmp/prometheus.yml \
  --storage.agent.path=/tmp/agent --web.listen-address=127.0.0.1:9090
