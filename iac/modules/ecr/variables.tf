variable "project" {
  description = "Project name used as the repository namespace (project/service)."
  type        = string
}

variable "repositories" {
  description = "Service names that need a repository."
  type        = list(string)
}

variable "kms_key_arn" {
  description = "ARN of the KMS key that encrypts the image layers."
  type        = string
}

variable "force_delete" {
  description = "Allow destroy to remove the repository even when it holds images."
  type        = bool
}

variable "keep_image_count" {
  description = "Number of most recent images kept by the lifecycle policy."
  type        = number
}
