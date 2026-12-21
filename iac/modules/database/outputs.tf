output "endpoint" {
  description = "Writer endpoint of the Aurora cluster (DATABASE_HOST)."
  value       = aws_rds_cluster.main.endpoint
}

output "cluster_identifier" {
  description = "Cluster identifier (CloudWatch alarm dimension)."
  value       = aws_rds_cluster.main.cluster_identifier
}

output "master_user_secret_arn" {
  description = "ARN of the RDS-managed master user secret (/password)."
  value       = aws_rds_cluster.main.master_user_secret[0].secret_arn
}

output "subnet_group_name" {
  description = "Name of the DB subnet group."
  value       = aws_db_subnet_group.main.name
}

output "global_cluster_id" {
  description = "ID of the Aurora Global Database (null when enable_dr = false)."
  value       = var.enable_dr ? aws_rds_global_cluster.main[0].id : null
}
