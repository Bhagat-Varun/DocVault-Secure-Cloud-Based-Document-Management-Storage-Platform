output "app_secret_arn" {
  description = "ARN of the runtime secret (JWT, document key, admin password, Redis token)."
  value       = aws_secretsmanager_secret.app.arn
}

output "smtp_secret_arn" {
  description = "ARN of the SES SMTP credential secret."
  value       = aws_secretsmanager_secret.smtp.arn
}

output "grafana_secret_arn" {
  description = "ARN of the Grafana admin password secret."
  value       = aws_secretsmanager_secret.grafana.arn
}
