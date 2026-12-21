variable "name_prefix" {
  description = "Prefix for the role names (project-environment)."
  type        = string
}

variable "partition" {
  description = "AWS partition used in the managed policy ARN."
  type        = string
}

variable "account_id" {
  description = "Account allowed to use the task roles (aws:SourceAccount condition)."
  type        = string
}

variable "app_secret_arn" {
  description = "ARN of the runtime secret the execution role may read."
  type        = string
}

variable "smtp_secret_arn" {
  description = "ARN of the SES SMTP secret the execution role may read."
  type        = string
}

variable "grafana_secret_arn" {
  description = "ARN of the Grafana secret the execution role may read."
  type        = string
}

variable "db_master_secret_arn" {
  description = "ARN of the RDS-managed master user secret."
  type        = string
}

variable "data_key_arn" {
  description = "ARN of the key that encrypts the secrets."
  type        = string
}

variable "documents_bucket_arn" {
  description = "ARN of the document bucket the services read and write."
  type        = string
}

variable "docs_key_arn" {
  description = "ARN of the key that encrypts document objects."
  type        = string
}

variable "amp_workspace_arn" {
  description = "ARN of the Amazon Managed Prometheus workspace the tasks write metrics to."
  type        = string
}

variable "enable_ecs_exec" {
  description = "Allow ECS Exec sessions inside the running tasks."
  type        = bool
}

variable "services" {
  description = "API services that need a task role."
  type = map(object({
    cpu         = number
    memory      = number
    min         = number
    max         = number
    spot_weight = number
  }))
}
