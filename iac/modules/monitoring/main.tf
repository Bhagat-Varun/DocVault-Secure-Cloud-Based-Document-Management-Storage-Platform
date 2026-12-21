# Every service ships its own Prometheus sidecar that remote-writes to this
# workspace; Grafana in the private admin tier queries it.
resource "aws_prometheus_workspace" "main" {
  alias = "${var.name_prefix}-metrics"
}

resource "aws_sns_topic" "alarms" {
  name              = "${var.name_prefix}-alarms"
  kms_master_key_id = "alias/aws/sns"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}
