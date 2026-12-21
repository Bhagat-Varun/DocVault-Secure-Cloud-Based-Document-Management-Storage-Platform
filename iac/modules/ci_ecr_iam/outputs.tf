output "policy_arn" {
  description = "ARN of the CI policy in use (created here, or the supplied existing_policy_arn)."
  value       = local.ci_policy_arn
}

output "policy_name" {
  description = "Name of the CI policy in use."
  value       = var.existing_policy_arn == null ? aws_iam_policy.ecr_push[0].name : data.aws_iam_policy.existing[0].name
}

output "iam_user_name" {
  description = "IAM user name for GitHub Actions (null if create_iam_user = false)."
  value       = var.create_iam_user ? aws_iam_user.ci[0].name : null
}

output "iam_user_arn" {
  description = "IAM user ARN for GitHub Actions (null if create_iam_user = false)."
  value       = var.create_iam_user ? aws_iam_user.ci[0].arn : null
}

output "access_key_id" {
  description = "Generated IAM Access Key ID (null unless create_iam_user and create_access_key are true)."
  value       = var.create_iam_user && var.create_access_key ? aws_iam_access_key.ci[0].id : null
}

output "secret_access_key" {
  description = "Generated IAM Secret Access Key (null unless create_iam_user and create_access_key are true)."
  value       = var.create_iam_user && var.create_access_key ? aws_iam_access_key.ci[0].secret : null
  sensitive   = true
}

output "oidc_role_arn" {
  description = "IAM role ARN for GitHub OIDC authentication (null if enable_github_oidc = false)."
  value       = var.enable_github_oidc ? aws_iam_role.github_ci[0].arn : null
}
