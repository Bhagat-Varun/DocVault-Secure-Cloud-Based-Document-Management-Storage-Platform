output "workspace_id" {
  description = "ID of the Amazon Managed Prometheus workspace."
  value       = aws_prometheus_workspace.main.id
}

output "workspace_arn" {
  description = "ARN of the Amazon Managed Prometheus workspace."
  value       = aws_prometheus_workspace.main.arn
}

output "prometheus_endpoint" {
  description = "Remote-write and query endpoint of the workspace."
  value       = aws_prometheus_workspace.main.prometheus_endpoint
}

output "alarm_topic_arn" {
  description = "ARN of the SNS topic that receives every CloudWatch alarm."
  value       = aws_sns_topic.alarms.arn
}
