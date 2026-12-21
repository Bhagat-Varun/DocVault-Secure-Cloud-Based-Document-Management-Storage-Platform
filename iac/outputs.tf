output "app_url" {
  description = "Public site URL: the custom domain when set, otherwise the Amplify branch URL."
  value       = local.app_url
}

output "ecr_registry" {
  description = "Registry that docker tag/push and CI use."
  value       = "${local.acct}.dkr.ecr.${var.region}.amazonaws.com"
}

output "ecr_repository_urls" {
  description = "Map of image name (user-service, admin-web, gradana...) to repository URL."
  value       = module.ecr.repository_urls
}

output "cluster_name" {
  description = "ECS cluster name."
  value       = module.ecs.cluster_name
}

output "private_subnet_ids" {
  description = "Private app subnet IDs (tasks and the internal ALB)."
  value       = module.network.app_subnet_ids
}

output "app_security_group_id" {
  description = "Security group of the ECS tasks."
  value       = module.security_groups.app_security_group_id
}

output "api_base_url" {
  description = "Public HTTP API URL used by the frontend build."
  value       = module.api_gateway.api_base_url
}

output "amplify_app_id" {
  description = "AWS Amplify app ID for the frontend CD workflow."
  value       = module.amplify.app_id
}

output "amplify_app_arn" {
  description = "ARN of the Amplify app."
  value       = module.amplify.app_arn
}

output "amplify_branch_name" {
  description = "Amplify branch that receives CD deployments."
  value       = module.amplify.branch_name
}

output "amplify_default_domain" {
  description = "Default Amplify domain of the frontend app."
  value       = module.amplify.default_domain
}

output "amplify_branch_url" {
  description = "HTTPS URL of the deployed frontend branch."
  value       = module.amplify.branch_url
}

output "frontend_artifacts_bucket" {
  description = "Bucket that keeps frontend build artifacts for rollbacks."
  value       = module.s3.artifacts_bucket
}

output "documents_bucket" {
  description = "Private bucket that stores encrypted document objects."
  value       = module.s3.documents_bucket
}

output "database_endpoint" {
  description = "Private Aurora writer endpoint."
  value       = module.database.endpoint
}

output "redis_primary_endpoint" {
  description = "Private ElastiCache primary endpoint used as the application cache."
  value       = module.redis.primary_endpoint
}

output "alb_dns_name" {
  description = "Internal application load balancer DNS name."
  value       = module.alb.alb_dns_name
}

output "admin_console_url" {
  description = "Private admin console URL; open it through an SSM port-forward."
  value       = "http://${module.alb.alb_dns_name}:8080"
}

output "grafana_url" {
  description = "Private Grafana URL; open it through an SSM port-forward on port 3001."
  value       = "http://${module.alb.alb_dns_name}:3001"
}

output "admin_ingress" {
  description = "Public admin load balancer: its DNS name (the CNAME target), the host names it serves and the certificate it uses. Null until both the domain and the certificate ARN are set."
  value = local.admin_ingress_enabled ? {
    alb_dns_name    = module.admin_ingress[0].admin_alb_dns_name
    alb_zone_id     = module.admin_ingress[0].admin_alb_zone_id
    hostnames       = module.admin_ingress[0].hostnames
    certificate_arn = module.admin_ingress[0].certificate_arn
  } : null
}

output "admin_console_public_url" {
  description = "Public admin console address (null while the public admin load balancer is disabled)."
  value       = local.admin_ingress_enabled ? "https://admin.${var.admin_ingress_domain}/admin/login" : null
}

output "grafana_public_url" {
  description = "Public Grafana address (null while the public admin load balancer is disabled)."
  value       = local.admin_ingress_enabled ? "https://grafana.${var.admin_ingress_domain}/grafana/" : null
}

output "amp_workspace_id" {
  description = "Amazon Managed Prometheus workspace that receives the metrics."
  value       = module.monitoring.workspace_id
}

output "secrets_arn" {
  description = "ARN of the runtime secret (JWT, document key, admin password, Redis token)."
  value       = module.secrets.app_secret_arn
}

output "email_sender" {
  description = "Address the application sends from (belongs to the hand-made SES identity)."
  value       = local.ses_from
}

output "smtp_secret_arn" {
  description = "Secret that holds SMTP_USERNAME and SMTP_PASSWORD for the hand-made SES SMTP user."
  value       = module.secrets.smtp_secret_arn
}

output "admin_bastion_instance_id" {
  description = "SSM tunnel instance ID (null when enable_bastion = false)."
  value       = module.admin_access.bastion_instance_id
}

output "admin_tunnel_policy_arn" {
  description = "Attach to any IAM user/role that may open the admin tunnel."
  value       = module.admin_access.admin_tunnel_policy_arn
}

output "ci_iam_policy_arn" {
  description = "ARN of the least-privilege IAM policy scoped to the ECR repositories."
  value       = module.ci_ecr_iam.policy_arn
}

output "ci_iam_user_name" {
  description = "IAM user name for GitHub Actions static credentials."
  value       = module.ci_ecr_iam.iam_user_name
}

output "ci_access_key_id" {
  description = "Generated IAM access key ID (null if create_ci_access_key = false)."
  value       = module.ci_ecr_iam.access_key_id
}

output "ci_secret_access_key" {
  description = "Generated IAM secret access key (null if create_ci_access_key = false)."
  value       = module.ci_ecr_iam.secret_access_key
  sensitive   = true
}

output "ci_oidc_role_arn" {
  description = "IAM role ARN for GitHub Actions OIDC (null if enable_github_oidc = false)."
  value       = module.ci_ecr_iam.oidc_role_arn
}
