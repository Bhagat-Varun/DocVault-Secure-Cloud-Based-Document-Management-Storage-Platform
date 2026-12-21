variable "enable_dr" {
  description = "Create the Aurora Global Database secondary cluster and the S3 replica bucket."
  type        = bool
}

variable "name_prefix" {
  description = "Prefix for the DR resource names (project-environment)."
  type        = string
}

variable "account_id" {
  description = "Account ID appended to the replica bucket name."
  type        = string
}

variable "region" {
  description = "Primary region (source_region of the secondary cluster)."
  type        = string
}

variable "engine_version" {
  description = "Aurora MySQL engine version of the secondary cluster."
  type        = string
}

variable "instance_class" {
  description = "Instance class of the secondary cluster instance."
  type        = string
}

variable "global_cluster_id" {
  description = "ID of the Aurora Global Database primary (null when enable_dr = false)."
  type        = string
  default     = null
}

variable "documents_bucket_id" {
  description = "ID of the primary document bucket that is replicated."
  type        = string
  default     = null
}

variable "documents_bucket_arn" {
  description = "ARN of the primary document bucket that is replicated."
  type        = string
  default     = null
}

variable "docs_key_arn" {
  description = "ARN of the primary document key (decrypt permission for replication)."
  type        = string
  default     = null
}

variable "force_destroy" {
  description = "Allow destroy to empty the replica bucket (true while testing)."
  type        = bool
}
