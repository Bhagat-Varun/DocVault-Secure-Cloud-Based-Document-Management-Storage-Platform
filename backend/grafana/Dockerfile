# Grafana for the private admin tier, pushed to ECR as docvault/grafana:<git sha>.
# ECS tasks have no internet access, so dashboards and the data source are baked in
# (provisioned from files) and nothing is downloaded at runtime.
FROM grafana/grafana-oss:13.0.2
COPY provisioning /etc/grafana/provisioning
COPY dashboards /var/lib/grafana/dashboards
# AWS-only dashboards (CloudWatch Container Insights, ECS disk and network). Kept
# in their own directory so `docker compose up` never loads them: the local stack
# has no CloudWatch datasource and every panel would show "datasource not found".
COPY dashboards-aws /var/lib/grafana/dashboards
# Apply Alpine OS security patches so base-image CVEs are remediated. The Grafana
# image already runs as uid 472, so apk needs root for this step only.
USER root
RUN apk update && apk upgrade
# Back to the image's default non-root user (uid 472).
USER 472
