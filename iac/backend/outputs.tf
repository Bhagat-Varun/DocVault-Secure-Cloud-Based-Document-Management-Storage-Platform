output "state_bucket_name" {
  description = "S3 bucket name used for remote Terraform state."
  value       = local.state_bucket_name
}

output "aws_region" {
  description = "AWS region hosting the state bucket."
  value       = var.aws_region
}