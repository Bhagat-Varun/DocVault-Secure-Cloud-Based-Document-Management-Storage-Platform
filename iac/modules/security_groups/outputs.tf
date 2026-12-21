output "vpclink_security_group_id" {
  description = "Security group attached to the API Gateway VPC link ENIs."
  value       = aws_security_group.vpclink.id
}

output "alb_security_group_id" {
  description = "Security group of the internal ALB."
  value       = aws_security_group.alb.id
}

output "app_security_group_id" {
  description = "Security group of the ECS tasks and tools."
  value       = aws_security_group.app.id
}

output "db_security_group_id" {
  description = "Security group of the Aurora cluster."
  value       = aws_security_group.db.id
}

output "redis_security_group_id" {
  description = "Security group of the ElastiCache replication group."
  value       = aws_security_group.redis.id
}

output "bastion_security_group_id" {
  description = "Security group of the SSM tunnel instance (no inbound rules)."
  value       = aws_security_group.bastion.id
}
