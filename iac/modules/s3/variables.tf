variable "name_prefix" {
  description = "Prefix for the bucket names (project-environment)."
  type        = string
}

variable "account_id" {
  description = "AWS account ID appended to both bucket names (they stay globally unique)."
  type        = string
}

variable "kms_key_arn" {
  description = "ARN of the key used for SSE-KMS on the document bucket."
  type        = string
}

variable "force_destroy" {
  description = "Allow destroy to empty the buckets (true while testing)."
  type        = bool
}
