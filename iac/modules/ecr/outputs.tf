output "repository_names" {
  description = "Map of service name to ECR repository name."
  value       = { for k, repo in aws_ecr_repository.repo : k => repo.name }
}

output "repository_urls" {
  description = "Map of service name to ECR repository URL."
  value       = { for k, repo in aws_ecr_repository.repo : k => repo.repository_url }
}

output "repository_arns" {
  description = "Map of service name to ECR repository ARN."
  value       = { for k, repo in aws_ecr_repository.repo : k => repo.arn }
}

output "registry_id" {
  description = "AWS account ID that owns the registry."
  value       = values(aws_ecr_repository.repo)[0].registry_id
}
