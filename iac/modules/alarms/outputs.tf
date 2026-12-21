output "tg_5xx_alarm_names" {
  description = "Map of service name to the 5xx alarm name."
  value       = { for k, alarm in aws_cloudwatch_metric_alarm.tg_5xx : k => alarm.alarm_name }
}

output "tg_unhealthy_alarm_names" {
  description = "Map of service name to the unhealthy-host alarm name."
  value       = { for k, alarm in aws_cloudwatch_metric_alarm.tg_unhealthy : k => alarm.alarm_name }
}
