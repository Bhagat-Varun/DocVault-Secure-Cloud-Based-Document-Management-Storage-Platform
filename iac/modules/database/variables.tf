variable "name_prefix" {
  description = "Prefix for the cluster, subnet group and parameter group names."
  type        = string
}

variable "engine_version" {
  description = "Aurora MySQL engine version."
  type        = string
}

variable "database_name" {
  description = "Initial database created in the cluster."
  type        = string
}

variable "instance_class" {
  description = "Instance class of the cluster instances."
  type        = string
}

variable "instance_count" {
  description = "Number of cluster instances."
  type        = number
}

variable "subnet_ids" {
  description = "Private data subnets for the DB subnet group."
  type        = list(string)
}

variable "security_group_id" {
  description = "Security group that accepts MySQL only from the ECS tasks."
  type        = string
}

variable "kms_key_arn" {
  description = "ARN of the key that encrypts storage, secrets and performance insights."
  type        = string
}

variable "deletion_protection" {
  description = "Protect the cluster (and keep a final snapshot) in a production account."
  type        = bool
}

variable "enable_dr" {
  description = "Create the Aurora Global Database primary that the DR region joins."
  type        = bool
}
