variable "name_prefix" {
  description = "Prefix for the replication group, subnet group and parameter group names."
  type        = string
}

variable "node_type" {
  description = "ElastiCache node type."
  type        = string
}

variable "subnet_ids" {
  description = "Private data subnets for the cache subnet group."
  type        = list(string)
}

variable "security_group_id" {
  description = "Security group that accepts Redis only from the ECS tasks."
  type        = string
}

variable "kms_key_arn" {
  description = "ARN of the key that encrypts the cache at rest."
  type        = string
}

variable "deletion_protection" {
  description = "When true, changes are scheduled for the maintenance window instead of applied now."
  type        = bool
}
