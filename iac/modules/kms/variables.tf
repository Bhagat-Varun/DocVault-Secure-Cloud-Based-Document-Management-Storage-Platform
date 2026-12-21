variable "name_prefix" {
  description = "Prefix used in key descriptions and aliases (project-environment)."
  type        = string
}

variable "account_id" {
  description = "AWS account ID that owns the keys (root principal of the key policy)."
  type        = string
}

variable "partition" {
  description = "AWS partition (aws, aws-cn, aws-us-gov)."
  type        = string
}
