output "primary_endpoint" {
  description = "Primary endpoint of the replication group (REDIS_HOST)."
  value       = aws_elasticache_replication_group.main.primary_endpoint_address
}

output "auth_token" {
  description = "Redis AUTH token, injected into the runtime secret."
  value       = random_password.redis.result
  sensitive   = true
}

output "replication_group_id" {
  description = "Replication group ID (CloudWatch alarm dimension)."
  value       = aws_elasticache_replication_group.main.replication_group_id
}
