output "secondary_cluster_identifier" {
  description = "Identifier of the DR Aurora cluster (null when enable_dr = false)."
  value       = try(aws_rds_cluster.secondary[0].cluster_identifier, null)
}

output "replica_bucket" {
  description = "Name of the DR document bucket (null when enable_dr = false)."
  value       = try(aws_s3_bucket.docs_dr[0].bucket, null)
}
