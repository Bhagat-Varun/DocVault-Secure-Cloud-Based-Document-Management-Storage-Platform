# Agent-mode Prometheus sidecar: scrapes the app container on localhost and
# remote-writes to Amazon Managed Service for Prometheus (SigV4, task role).
global:
  scrape_interval: 30s
  external_labels:
    service: "__SERVICE_NAME__"
    environment: "__ENVIRONMENT__"
scrape_configs:
  - job_name: app
    metrics_path: /metrics
    static_configs:
      - targets: ["127.0.0.1:8000"]
remote_write:
  - url: "__AMP_REMOTE_WRITE_URL__"
    sigv4:
      region: "__AWS_REGION__"
    queue_config:
      max_samples_per_send: 1000
      max_shards: 4
