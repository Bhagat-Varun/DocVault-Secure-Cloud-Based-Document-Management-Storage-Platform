# Sidecar pushed to ECR as docvault/prometheus:<git sha>. ECS tasks run in
# private subnets with no internet, so nothing may be pulled from Docker Hub at runtime.
FROM prom/prometheus:v3.16.0
COPY prometheus.yml.tpl /etc/prometheus/prometheus.yml.tpl
COPY --chmod=755 entrypoint.sh /entrypoint.sh
USER nobody
ENTRYPOINT ["/entrypoint.sh"]
