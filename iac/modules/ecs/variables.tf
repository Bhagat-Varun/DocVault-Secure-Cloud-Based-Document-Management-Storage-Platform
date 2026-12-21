variable "name_prefix" {
  description = "Prefix for the cluster, discovery services and task definitions."
  type        = string
}

variable "project" {
  description = "Project name used in the log group paths and image base."
  type        = string
}

variable "environment" {
  description = "Environment label used in the log group paths."
  type        = string
}

variable "region" {
  description = "Region of the ECR registry, CloudWatch Logs and SES endpoint."
  type        = string
}

variable "image_base" {
  description = "Registry prefix of every image (account.dkr.ecr.region.amazonaws.com/project)."
  type        = string
}

variable "image_tag" {
  description = "Image tag of the FIRST deployment (CI repoints it afterwards)."
  type        = string
}

variable "services" {
  description = "API services and their Fargate sizing and scaling bounds."
  type = map(object({
    cpu         = number
    memory      = number
    min         = number
    max         = number
    spot_weight = number
  }))
}

variable "lb_services" {
  description = "Services behind the ALB (excludes the private admin-service)."
  type = map(object({
    cpu         = number
    memory      = number
    min         = number
    max         = number
    spot_weight = number
  }))
}

variable "discovery_names" {
  description = "Cloud Map record name per service and per private tool."
  type        = map(string)
}

variable "namespace" {
  description = "Cloud Map private DNS namespace (also SERVICE_DISCOVERY_DOMAIN)."
  type        = string
}

variable "vpc_id" {
  description = "VPC that hosts the Cloud Map namespace."
  type        = string
}

variable "subnet_ids" {
  description = "Private app subnets the tasks run in."
  type        = list(string)
}

variable "security_group_id" {
  description = "Security group of the tasks."
  type        = string
}

variable "vpc_cidr" {
  description = "VPC CIDR allowed to set X-Forwarded-For (FORWARDED_ALLOW_IPS)."
  type        = string
}

variable "app_url" {
  description = "Public site origin used for CORS and links in emails."
  type        = string
}

variable "support_email" {
  description = "Support address shown to users."
  type        = string
}

variable "admin_email" {
  description = "Email of the first admin account created on first boot."
  type        = string
}

variable "admin_console_url" {
  description = "Public origin of the admin console, used for administrator invite links."
  type        = string
}

variable "ses_from" {
  description = "Verified SES sender address."
  type        = string
}

variable "documents_bucket" {
  description = "S3 bucket that stores document objects."
  type        = string
}

variable "docs_key_arn" {
  description = "ARN of the key that encrypts document objects."
  type        = string
}

variable "database_endpoint" {
  description = "Aurora writer endpoint."
  type        = string
}

variable "database_name" {
  description = "Database name created in the cluster."
  type        = string
}

variable "database_master_secret_arn" {
  description = "ARN of the RDS-managed master user secret."
  type        = string
}

variable "redis_host" {
  description = "ElastiCache primary endpoint."
  type        = string
}

variable "app_secret_arn" {
  description = "ARN of the runtime secret injected into the tasks."
  type        = string
}

variable "smtp_secret_arn" {
  description = "ARN of the SES SMTP secret injected into the tasks."
  type        = string
}

variable "execution_role_arn" {
  description = "ARN of the shared task execution role."
  type        = string
}

variable "task_role_arns" {
  description = "Map of service name to task role ARN."
  type        = map(string)
}

variable "target_group_arns" {
  description = "Map of service name to ALB target group ARN."
  type        = map(string)
}

variable "alarm_names" {
  description = "Alarm names used by the ECS deployment circuit breaker."
  type = object({
    tg_5xx       = map(string)
    tg_unhealthy = map(string)
  })
}

variable "amp_endpoint" {
  description = "Amazon Managed Prometheus endpoint the sidecar remote-writes to."
  type        = string
}

variable "log_retention_days" {
  description = "Retention of every service log group."
  type        = number
}

variable "max_upload_mb" {
  description = "Largest upload accepted by the document service (<= 9 for API Gateway)."
  type        = number
}

variable "trusted_proxy_hops" {
  description = "Proxies that append X-Forwarded-For in front of the API services."
  type        = number
}

variable "enable_ecs_exec" {
  description = "Allow ECS Exec sessions inside the running tasks."
  type        = bool
}
