variable "name_prefix" {
  description = "Prefix used for IAM policies and roles."
  type        = string
}

variable "environment" {
  description = "Environment suffix used to scope ECS deployment permissions."
  type        = string
  default     = "prod"
}

variable "repository_arns" {
  description = "List of Amazon ECR repository ARNs that CI is allowed to push images to."
  type        = list(string)

  validation {
    condition     = length(var.repository_arns) > 0
    error_message = "At least one ECR repository ARN must be provided."
  }
}

variable "existing_policy_arn" {
  description = "ARN of an existing CI policy to reuse instead of creating the docvault-ci-ecr-push policy. Use this when the policy already exists outside Terraform state."
  type        = string
  default     = null
}

variable "enable_amplify_permissions" {
  description = "Grant the CI identity Amplify Hosting app/branch/deployment/tagging permissions, scoped to apps in this account + region."
  type        = bool
  default     = false
}

variable "allow_create_repository" {
  description = "Grant ecr:CreateRepository on the managed repository ARNs (normally false when Terraform manages repos)."
  type        = bool
  default     = false
}

variable "create_iam_user" {
  description = "Create a dedicated IAM user for GitHub Actions static credentials. Set to false if the user already exists manually."
  type        = bool
  default     = false
}

variable "iam_user_name" {
  description = "Name of the IAM user created for CI."
  type        = string
  default     = "docvault-github-ci"
}

variable "create_access_key" {
  description = "Whether Terraform should generate an IAM access key (stores secret in tfstate if true; false lets you create it in AWS IAM Console)."
  type        = bool
  default     = false
}

variable "enable_github_oidc" {
  description = "Create an IAM role trusting GitHub Actions OIDC in addition to (or instead of) an IAM user."
  type        = bool
  default     = false
}

variable "create_oidc_provider" {
  description = "Create the AWS IAM OIDC provider for token.actions.githubusercontent.com (set false if one already exists in this AWS account)."
  type        = bool
  default     = true
}

variable "github_org" {
  description = "GitHub owner or organization name (for OIDC trust policy)."
  type        = string
  default     = "AryanV5314"
}

variable "github_repo" {
  description = "GitHub repository name (for OIDC trust policy)."
  type        = string
  default     = "DocVault"
}

variable "github_branches" {
  description = "Branches permitted to assume the GitHub OIDC role."
  type        = list(string)
  default     = ["main"]
}

variable "tags" {
  description = "Tags applied to IAM resources."
  type        = map(string)
  default     = {}
}
